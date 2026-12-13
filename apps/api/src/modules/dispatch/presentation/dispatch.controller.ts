import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { Idempotent } from '@nestjs/idempotency';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  AcceptRescheduleRequest,
  AssignOperatorRequest,
  BookingChange,
  ConfirmBookingRequest,
  Id,
  OperatorCandidate,
  OperatorCandidatesQuery,
  RescheduleResult,
} from '@sernus/contracts';
import { CurrentMember, MemberCan, type Member } from '../../../shared/presentation/member.js';
import {
  AcceptRescheduleWithOperatorUseCase,
  ConfirmWithOperatorUseCase,
  OperatorCandidatesUseCase,
  ReassignOperatorUseCase,
} from '../application/assign-operator.use-case.js';

const CHANGED = 'Changed meanwhile (details.changedBy.name when known); reload';
const REFUSED = 'MEMBER_UNAVAILABLE (details.conflicts), NOT_JOB_TAKER, BOOKINGS_NEED_MEMBER (details.bookingIds)';

/** Who does a booking's job (P01): confirm with an operator, reassign, accept a reschedule, and the picker. The Owner or an Admin. */
@ApiTags('bookings')
@ApiBearerAuth()
@Controller('provider/bookings')
export class DispatchController {
  constructor(
    private readonly confirmWithOperator: ConfirmWithOperatorUseCase,
    private readonly reassignOperator: ReassignOperatorUseCase,
    private readonly operatorCandidates: OperatorCandidatesUseCase,
    private readonly acceptRescheduleWithOperator: AcceptRescheduleWithOperatorUseCase,
  ) {}

  @ApiOperation({ summary: 'Confirm a Pending booking with its operator (Owner or Admin)', description: 'Pending → Booked with a member free then, until 1 hour before the start. No confirm without an operator.' })
  @Post(':id/confirm')
  @MemberCan('confirm', 'Booking')
  @HttpCode(200)
  @Idempotent()
  @ApiResponse({ status: 200, description: 'Booked and assigned; the auto-cancel job is removed', standardSchema: BookingChange })
  @ApiResponse({ status: 403, description: 'Only the Owner or an Admin confirms' })
  @ApiResponse({ status: 404, description: 'No such booking in this business' })
  @ApiResponse({ status: 409, description: CHANGED })
  @ApiResponse({ status: 422, description: `CONFIRM_TOO_LATE, INVALID_TRANSITION (details.status), ${REFUSED}` })
  confirm(@CurrentMember() member: Member, @Param('id', { schema: Id }) id: string, @Body({ schema: ConfirmBookingRequest }) body: ConfirmBookingRequest): Promise<BookingChange> {
    return this.confirmWithOperator.execute(member, id, body);
  }

  @ApiOperation({ summary: 'Reassign a Booked job to another operator (Owner or Admin)', description: 'Until the job starts (On the way); the booking’s version stays.' })
  @Post(':id/assign')
  @MemberCan('assign', 'Booking')
  @HttpCode(200)
  @Idempotent()
  @ApiResponse({ status: 200, description: 'The job is with the new operator', standardSchema: BookingChange })
  @ApiResponse({ status: 403, description: 'Only the Owner or an Admin assigns' })
  @ApiResponse({ status: 404, description: 'No such booking in this business' })
  @ApiResponse({ status: 409, description: CHANGED })
  @ApiResponse({ status: 422, description: `JOB_STARTED, SAME_OPERATOR, INVALID_TRANSITION (details.status), ${REFUSED}` })
  assign(@CurrentMember() member: Member, @Param('id', { schema: Id }) id: string, @Body({ schema: AssignOperatorRequest }) body: AssignOperatorRequest): Promise<BookingChange> {
    return this.reassignOperator.execute(member, id, body);
  }

  @ApiOperation({
    summary: 'Accept a reschedule request with an operator free then (Owner or Admin)',
    description: 'Until 1 hour before the current start. The booking moves to the requested time with this member; if nobody is free, only Decline is possible.',
  })
  @Post(':id/reschedule/accept')
  @MemberCan('reschedule', 'Booking')
  @HttpCode(200)
  @Idempotent()
  @ApiResponse({ status: 200, description: 'Accepted: the booking is at the new time with this operator', standardSchema: RescheduleResult })
  @ApiResponse({ status: 403, description: 'Only the Owner or an Admin answers' })
  @ApiResponse({ status: 404, description: 'No such booking in this business' })
  @ApiResponse({ status: 409, description: CHANGED })
  @ApiResponse({ status: 422, description: `NO_RESCHEDULE_REQUEST, RESCHEDULE_EXPIRED, SLOT_NOT_OFFERED, ${REFUSED}` })
  acceptReschedule(
    @CurrentMember() member: Member,
    @Param('id', { schema: Id }) id: string,
    @Body({ schema: AcceptRescheduleRequest }) body: AcceptRescheduleRequest,
  ): Promise<RescheduleResult> {
    return this.acceptRescheduleWithOperator.execute(member, id, body);
  }

  @ApiOperation({
    summary: 'Who can take this booking’s job (the assign picker)',
    description: 'Everyone who takes jobs: free or why not, other jobs that day, and who has it now. `for=reschedule`: at the time a waiting reschedule request asks for.',
  })
  @Get(':id/candidates')
  @MemberCan('assign', 'Booking')
  @ApiResponse({ status: 200, description: 'Team members who take jobs, in team order', standardSchema: OperatorCandidate.array() })
  @ApiResponse({ status: 403, description: 'Only the Owner or an Admin assigns' })
  @ApiResponse({ status: 404, description: 'No such booking in this business' })
  @ApiResponse({ status: 422, description: 'NO_RESCHEDULE_REQUEST (for=reschedule with none waiting)' })
  candidates(@CurrentMember() member: Member, @Param('id', { schema: Id }) id: string, @Query({ schema: OperatorCandidatesQuery }) query: OperatorCandidatesQuery): Promise<OperatorCandidate[]> {
    return this.operatorCandidates.execute(member, id, query);
  }
}
