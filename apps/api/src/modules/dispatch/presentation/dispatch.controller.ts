import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { Idempotent } from '@nestjs/idempotency';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  AcceptRescheduleRequest,
  AssignOperatorRequest,
  AssignPicRequest,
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
  AssignPicUseCase,
  ConfirmWithOperatorUseCase,
  OperatorCandidatesUseCase,
  ReassignOperatorUseCase,
} from '../application/assign-operator.use-case.js';

const CHANGED = 'Changed meanwhile (details.changedBy.name when known); reload';
const REFUSED = 'MEMBER_UNAVAILABLE (details.conflicts), NOT_JOB_TAKER, BOOKINGS_NEED_MEMBER (details.bookingIds)';

/** Who does a booking's job (P01, P03): confirm with an operator, reassign, accept a reschedule, a quote job's PIC, and the pickers. The Owner or an Admin. */
@ApiTags('bookings')
@ApiBearerAuth()
@Controller('provider/bookings')
export class DispatchController {
  constructor(
    private readonly confirmWithOperator: ConfirmWithOperatorUseCase,
    private readonly reassignOperator: ReassignOperatorUseCase,
    private readonly operatorCandidates: OperatorCandidatesUseCase,
    private readonly acceptRescheduleWithOperator: AcceptRescheduleWithOperatorUseCase,
    private readonly assignPicUseCase: AssignPicUseCase,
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
  @ApiResponse({ status: 422, description: `CONFIRM_TOO_LATE, INVALID_TRANSITION (details.status), PROVIDER_SUSPENDED, ${REFUSED}` })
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
  @ApiResponse({ status: 422, description: `JOB_STARTED, SAME_OPERATOR, PIC_JOB (a quote job: assign its PIC), INVALID_TRANSITION (details.status), ${REFUSED}` })
  assign(@CurrentMember() member: Member, @Param('id', { schema: Id }) id: string, @Body({ schema: AssignOperatorRequest }) body: AssignOperatorRequest): Promise<BookingChange> {
    return this.reassignOperator.execute(member, id, body);
  }

  @ApiOperation({
    summary: 'Assign or change a quote job’s person in charge (Owner or Admin)',
    description: 'From Booked until the job is finished, mid-job included. The member must take jobs and be free on every day still to come; the booking’s version stays.',
  })
  @Post(':id/pic')
  @MemberCan('assign', 'Booking')
  @HttpCode(200)
  @Idempotent()
  @ApiResponse({ status: 200, description: 'The member is in charge; the customer, the new and any previous PIC are told', standardSchema: BookingChange })
  @ApiResponse({ status: 403, description: 'Only the Owner or an Admin assigns' })
  @ApiResponse({ status: 404, description: 'No such booking in this business' })
  @ApiResponse({ status: 409, description: CHANGED })
  @ApiResponse({ status: 422, description: `NOT_QUOTE_JOB, SAME_PIC, INVALID_TRANSITION (details.status), ${REFUSED}; MEMBER_UNAVAILABLE also has details.dates` })
  assignPic(@CurrentMember() member: Member, @Param('id', { schema: Id }) id: string, @Body({ schema: AssignPicRequest }) body: AssignPicRequest): Promise<BookingChange> {
    return this.assignPicUseCase.execute(member, id, body);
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
    description:
      'Everyone who takes jobs: free or why not, other jobs that day, and who has it now. `for=reschedule`: at the time a waiting reschedule request asks for. A quote job (the Assign PIC picker) checks every day still to come and names the days that clash (`conflictDates`).',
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
