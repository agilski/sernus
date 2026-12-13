import { Body, Controller, HttpCode, Param, Post } from '@nestjs/common';
import { Idempotent } from '@nestjs/idempotency';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { BookingChange, DeclineBookingRequest, DeclineRescheduleRequest, Id, ProviderCancelRequest, RescheduleResult } from '@sernus/contracts';
import { CurrentMember, MemberCan, type Member } from '../../../shared/presentation/member.js';
import { DeclineBookingUseCase } from '../application/answer-booking.use-case.js';
import { ProviderCancelBookingUseCase } from '../application/cancel-booking.use-case.js';
import { DeclineRescheduleUseCase } from '../application/reschedule-booking.use-case.js';

const CHANGED = 'Changed meanwhile (details.changedBy.name when known); reload';

/** The provider declining a Pending booking or cancelling a Booked one (P01): the Owner or an Admin. Confirm needs an operator, so dispatch owns it. */
@ApiTags('bookings')
@ApiBearerAuth()
@Controller('provider/bookings')
export class ProviderBookingsController {
  constructor(
    private readonly declineBooking: DeclineBookingUseCase,
    private readonly cancelBooking: ProviderCancelBookingUseCase,
    private readonly declineReschedule: DeclineRescheduleUseCase,
  ) {}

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

  @ApiOperation({ summary: 'Cancel a Booked booking with a reason (Owner or Admin)', description: 'Until 2 hours before the start; the customer sees the reason. A Pending booking is declined instead.' })
  @Post(':id/cancel')
  @MemberCan('cancel', 'Booking')
  @HttpCode(200)
  @Idempotent()
  @ApiResponse({ status: 200, description: 'Cancelled by the provider; the slot is free again and the operator’s job ends', standardSchema: BookingChange })
  @ApiResponse({ status: 403, description: 'Only the Owner or an Admin cancels' })
  @ApiResponse({ status: 404, description: 'No such booking in this business' })
  @ApiResponse({ status: 409, description: CHANGED })
  @ApiResponse({ status: 422, description: 'BOOKING_LOCKED, USE_DECLINE (still Pending), INVALID_TRANSITION (details.status)' })
  cancel(@CurrentMember() member: Member, @Param('id', { schema: Id }) id: string, @Body({ schema: ProviderCancelRequest }) body: ProviderCancelRequest): Promise<BookingChange> {
    return this.cancelBooking.execute(member, id, body);
  }

  @ApiOperation({ summary: 'Decline a reschedule request with a reason (Owner or Admin)', description: 'The booking keeps its original time; the customer sees the reason. Accepting needs an operator, so dispatch owns it.' })
  @Post(':id/reschedule/decline')
  @MemberCan('reschedule', 'Booking')
  @HttpCode(200)
  @Idempotent()
  @ApiResponse({ status: 200, description: 'Declined; the original time stays', standardSchema: RescheduleResult })
  @ApiResponse({ status: 403, description: 'Only the Owner or an Admin answers' })
  @ApiResponse({ status: 404, description: 'No such booking in this business' })
  @ApiResponse({ status: 409, description: CHANGED })
  @ApiResponse({ status: 422, description: 'NO_RESCHEDULE_REQUEST or RESCHEDULE_EXPIRED' })
  declineRescheduleRequest(
    @CurrentMember() member: Member,
    @Param('id', { schema: Id }) id: string,
    @Body({ schema: DeclineRescheduleRequest }) body: DeclineRescheduleRequest,
  ): Promise<RescheduleResult> {
    return this.declineReschedule.execute(member, id, body);
  }
}
