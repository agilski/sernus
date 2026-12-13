import { Body, Controller, Post } from '@nestjs/common';
import { Idempotent } from '@nestjs/idempotency';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { CreateBookingRequest, CustomerBooking } from '@sernus/contracts';
import { AccountKind, CurrentUser, type AuthUser } from '../../../shared/presentation/auth.js';
import { CreateBookingUseCase } from '../application/create-booking.use-case.js';

/** A customer's bookings (C04 booking form, C05 confirmation). */
@ApiTags('bookings')
@ApiBearerAuth()
@Controller('bookings')
export class BookingsController {
  constructor(private readonly create: CreateBookingUseCase) {}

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
}
