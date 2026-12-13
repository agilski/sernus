import { Body, Controller, HttpCode, Param, Post } from '@nestjs/common';
import { Idempotent } from '@nestjs/idempotency';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { BookingChange, CreateBookingRequest, CustomerBooking, CustomerCancelRequest, Id } from '@sernus/contracts';
import { AccountKind, CurrentUser, type AuthUser } from '../../../shared/presentation/auth.js';
import { CustomerCancelBookingUseCase } from '../application/cancel-booking.use-case.js';
import { CreateBookingUseCase } from '../application/create-booking.use-case.js';

/** A customer's bookings (C04 booking form, C05 confirmation). */
@ApiTags('bookings')
@ApiBearerAuth()
@Controller('bookings')
export class BookingsController {
  constructor(
    private readonly create: CreateBookingUseCase,
    private readonly cancelBooking: CustomerCancelBookingUseCase,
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
      'SLOT_TAKEN, SLOT_NOT_OFFERED, ONGOING_SERVICE (details.bookingId), OUT_OF_AREA, SERVICE_UNAVAILABLE, QUANTITY_TOO_HIGH (details.max) or PHOTO_INVALID',
  })
  book(@CurrentUser() user: AuthUser, @Body({ schema: CreateBookingRequest }) body: CreateBookingRequest): Promise<CustomerBooking> {
    return this.create.execute(user, body);
  }

  @ApiOperation({
    summary: 'Cancel my booking with a reason (customers)',
    description: 'Pending or Booked, until 2 hours before the start. Pick a reason from the cancel sheet; a note is optional. The slot reopens; no charge.',
  })
  @Post(':id/cancel')
  @AccountKind('customer')
  @HttpCode(200)
  @Idempotent()
  @ApiResponse({ status: 200, description: 'Cancelled', standardSchema: BookingChange })
  @ApiResponse({ status: 404, description: 'Not one of your bookings' })
  @ApiResponse({ status: 409, description: 'Changed meanwhile (details.changedBy.name when known); reload' })
  @ApiResponse({ status: 422, description: 'BOOKING_LOCKED (within 2 hours of the start), INVALID_TRANSITION (details.status: from On the way on, or already over)' })
  cancel(@CurrentUser() user: AuthUser, @Param('id', { schema: Id }) id: string, @Body({ schema: CustomerCancelRequest }) body: CustomerCancelRequest): Promise<BookingChange> {
    return this.cancelBooking.execute(user, id, body);
  }
}
