import { Body, Controller, HttpCode, Param, Post } from '@nestjs/common';
import { Idempotent } from '@nestjs/idempotency';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { BookingChange, ConfirmBookingRequest, DeclineBookingRequest, Id } from '@sernus/contracts';
import { CurrentMember, MemberCan, type Member } from '../../../shared/presentation/member.js';
import { ConfirmBookingUseCase, DeclineBookingUseCase } from '../application/answer-booking.use-case.js';

const CHANGED = 'Changed meanwhile (details.changedBy.name when known); reload';

/** The provider answering a Pending booking (P01): the Owner or an Admin of its business. */
@ApiTags('bookings')
@ApiBearerAuth()
@Controller('provider/bookings')
export class ProviderBookingsController {
  constructor(
    private readonly confirmBooking: ConfirmBookingUseCase,
    private readonly declineBooking: DeclineBookingUseCase,
  ) {}

  @ApiOperation({ summary: 'Confirm a Pending booking (Owner or Admin)', description: 'Pending → Booked, until 1 hour before the start.' })
  @Post(':id/confirm')
  @MemberCan('confirm', 'Booking')
  @HttpCode(200)
  @Idempotent()
  @ApiResponse({ status: 200, description: 'Booked; the auto-cancel job is removed', standardSchema: BookingChange })
  @ApiResponse({ status: 403, description: 'Only the Owner or an Admin confirms' })
  @ApiResponse({ status: 404, description: 'No such booking in this business' })
  @ApiResponse({ status: 409, description: CHANGED })
  @ApiResponse({ status: 422, description: 'CONFIRM_TOO_LATE, INVALID_TRANSITION (details.status)' })
  confirm(@CurrentMember() member: Member, @Param('id', { schema: Id }) id: string, @Body({ schema: ConfirmBookingRequest }) body: ConfirmBookingRequest): Promise<BookingChange> {
    return this.confirmBooking.execute(member, id, body);
  }

  @ApiOperation({ summary: 'Decline a Pending booking with a reason (Owner or Admin)', description: 'Pending → Cancelled; the customer sees the reason and the slot is freed.' })
  @Post(':id/decline')
  @MemberCan('decline', 'Booking')
  @HttpCode(200)
  @Idempotent()
  @ApiResponse({ status: 200, description: 'Cancelled (declined); the slot is free again', standardSchema: BookingChange })
  @ApiResponse({ status: 403, description: 'Only the Owner or an Admin declines' })
  @ApiResponse({ status: 404, description: 'No such booking in this business' })
  @ApiResponse({ status: 409, description: CHANGED })
  @ApiResponse({ status: 422, description: 'INVALID_TRANSITION (details.status)' })
  decline(@CurrentMember() member: Member, @Param('id', { schema: Id }) id: string, @Body({ schema: DeclineBookingRequest }) body: DeclineBookingRequest): Promise<BookingChange> {
    return this.declineBooking.execute(member, id, body);
  }
}
