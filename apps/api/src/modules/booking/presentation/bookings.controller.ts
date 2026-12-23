import { Body, Controller, HttpCode, Param, Post } from '@nestjs/common';
import { Idempotent } from '@nestjs/idempotency';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  BookingChange,
  CreateBookingRequest,
  CustomerBooking,
  CustomerCancelRequest,
  Id,
  RescheduleBookingRequest,
  RescheduleResult,
  TechnicianDidntComeRequest,
  WithdrawRescheduleRequest,
} from '@sernus/contracts';
import { AccountKind, CurrentUser, type AuthUser } from '../../../shared/presentation/auth.js';
import { CustomerCancelBookingUseCase } from '../application/cancel-booking.use-case.js';
import { CreateBookingUseCase } from '../application/create-booking.use-case.js';
import { TechnicianDidntComeUseCase } from '../application/no-show.use-case.js';
import { RescheduleBookingUseCase, WithdrawRescheduleUseCase } from '../application/reschedule-booking.use-case.js';

const CHANGED = 'Changed meanwhile (details.changedBy.name when known); reload';

/** A customer's bookings (C04 booking form, C05 confirmation). */
@ApiTags('bookings')
@ApiBearerAuth()
@Controller('bookings')
export class BookingsController {
  constructor(
    private readonly create: CreateBookingUseCase,
    private readonly cancelBooking: CustomerCancelBookingUseCase,
    private readonly rescheduleBooking: RescheduleBookingUseCase,
    private readonly withdrawReschedule: WithdrawRescheduleUseCase,
    private readonly didntCome: TechnicianDidntComeUseCase,
  ) {}

  @ApiOperation({
    summary: 'Book Now: book a standard service into a free slot (customers)',
    description:
      'Give `start` for an hourly service (it takes duration × quantity hours) or `date` for a full-day one (it starts at that day’s opening). ' +
      'The address is a saved one or typed text with the pin the customer confirmed; `saveAs` saves it after booking. The slot is held and the booking is Pending until the provider answers.',
  })
  @Post()
  @AccountKind('customer')
  @Idempotent()
  @ApiResponse({ status: 201, description: 'Booked, Pending; `confirmBy` is when it auto-cancels if not answered', standardSchema: CustomerBooking })
  @ApiResponse({ status: 403, description: 'CUSTOMER_BANNED' })
  @ApiResponse({ status: 404, description: 'Service, provider or saved address not found' })
  @ApiResponse({
    status: 422,
    description:
      'SLOT_TAKEN, SLOT_NOT_OFFERED, ONGOING_SERVICE (details.bookingId), OUT_OF_AREA, SERVICE_UNAVAILABLE, BOOKINGS_PAUSED (an admin fee statement is unpaid), QUANTITY_TOO_HIGH (details.max) or PHOTO_INVALID',
  })
  book(@CurrentUser() user: AuthUser, @Body({ schema: CreateBookingRequest }) body: CreateBookingRequest): Promise<CustomerBooking> {
    return this.create.execute(user, body);
  }

  @ApiOperation({
    summary: 'Cancel my booking with a reason (customers)',
    description: 'Pending or Booked, until 2 hours before the start; a quote request until its quote is accepted (12.1). Pick a reason from the cancel sheet; a note is optional. The slot reopens; no charge.',
  })
  @Post(':id/cancel')
  @AccountKind('customer')
  @HttpCode(200)
  @Idempotent()
  @ApiResponse({ status: 200, description: 'Cancelled', standardSchema: BookingChange })
  @ApiResponse({ status: 404, description: 'Not one of your bookings' })
  @ApiResponse({ status: 409, description: CHANGED })
  @ApiResponse({ status: 422, description: 'BOOKING_LOCKED (within 2 hours of the start), INVALID_TRANSITION (details.status: from On the way on, or already over)' })
  cancel(@CurrentUser() user: AuthUser, @Param('id', { schema: Id }) id: string, @Body({ schema: CustomerCancelRequest }) body: CustomerCancelRequest): Promise<BookingChange> {
    return this.cancelBooking.execute(user, id, body);
  }

  @ApiOperation({
    summary: "Technician didn't come: cancel my booking (customers)",
    description:
      'A standard booking still Booked (nobody On the way) from 1 hour after its start. Cancels it with no charge; the slot reopens and Sernus gets a report (13.1).',
  })
  @Post(':id/technician-didnt-come')
  @AccountKind('customer')
  @HttpCode(200)
  @Idempotent()
  @ApiResponse({ status: 200, description: 'Cancelled', standardSchema: BookingChange })
  @ApiResponse({ status: 404, description: 'Not one of your bookings' })
  @ApiResponse({ status: 409, description: CHANGED })
  @ApiResponse({ status: 422, description: 'NO_SHOW_TOO_EARLY (details.opensAt), INVALID_TRANSITION (details.status: not Booked, or a quote job)' })
  technicianDidntCome(@CurrentUser() user: AuthUser, @Param('id', { schema: Id }) id: string, @Body({ schema: TechnicianDidntComeRequest }) body: TechnicianDidntComeRequest): Promise<BookingChange> {
    return this.didntCome.execute(user, id, body);
  }

  @ApiOperation({
    summary: 'Reschedule my booking (customers)',
    description:
      'Until 2 hours before the start. Pending: the booking moves to the new time. Booked: a request the provider answers by 1 hour before the current start; ' +
      'the booking keeps its time until accepted. One request at a time. `start` for a booking by the hour (same length), `date` for a full-day one.',
  })
  @Post(':id/reschedule')
  @AccountKind('customer')
  @HttpCode(200)
  @Idempotent()
  @ApiResponse({ status: 200, description: 'Moved (Pending, `reschedule` null) or requested (Booked, `reschedule` pending)', standardSchema: RescheduleResult })
  @ApiResponse({ status: 404, description: 'Not one of your bookings' })
  @ApiResponse({ status: 409, description: CHANGED })
  @ApiResponse({
    status: 422,
    description: 'BOOKING_LOCKED, INVALID_TRANSITION (details.status), RESCHEDULE_PENDING (details.requestId), SAME_TIME, SLOT_TAKEN or SLOT_NOT_OFFERED',
  })
  reschedule(@CurrentUser() user: AuthUser, @Param('id', { schema: Id }) id: string, @Body({ schema: RescheduleBookingRequest }) body: RescheduleBookingRequest): Promise<RescheduleResult> {
    return this.rescheduleBooking.execute(user, id, body);
  }

  @ApiOperation({ summary: 'Withdraw my reschedule request (customers)', description: 'The booking keeps its time; another request can follow while more than 2 hours before the start.' })
  @Post(':id/reschedule/withdraw')
  @AccountKind('customer')
  @HttpCode(200)
  @Idempotent()
  @ApiResponse({ status: 200, description: 'Withdrawn', standardSchema: RescheduleResult })
  @ApiResponse({ status: 404, description: 'Not one of your bookings' })
  @ApiResponse({ status: 409, description: CHANGED })
  @ApiResponse({ status: 422, description: 'NO_RESCHEDULE_REQUEST' })
  withdraw(@CurrentUser() user: AuthUser, @Param('id', { schema: Id }) id: string, @Body({ schema: WithdrawRescheduleRequest }) body: WithdrawRescheduleRequest): Promise<RescheduleResult> {
    return this.withdrawReschedule.execute(user, id, body);
  }
}
