import { Body, Controller, Delete, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { Idempotent } from '@nestjs/idempotency';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { CreateDaysOffRequest, DayOffRequest, DaysOffQuery, Id, TeamSchedule, TeamScheduleQuery } from '@sernus/contracts';
import { CurrentMember, MemberRoute, type Member } from '../../../shared/presentation/member.js';
import {
  CancelDaysOffUseCase,
  DecideDaysOffUseCase,
  ListDaysOffUseCase,
  RequestDaysOffUseCase,
  TeamScheduleUseCase,
} from '../application/days-off.use-case.js';

const WHO_DECIDES = 'The Owner decides anyone’s (an Admin’s own go to the Owner); an Admin decides Operators’';

/** P06 Days off: every member asks for their own; Admins and the Owner approve and set them. */
@ApiTags('provider')
@ApiBearerAuth()
@MemberRoute()
@Controller('provider/days-off')
export class DaysOffController {
  constructor(
    private readonly requestDaysOff: RequestDaysOffUseCase,
    private readonly decideDaysOff: DecideDaysOffUseCase,
    private readonly cancelDaysOff: CancelDaysOffUseCase,
    private readonly listDaysOff: ListDaysOffUseCase,
  ) {}

  @ApiOperation({ summary: 'List days-off requests', description: 'Operators see their own; Admins and the Owner see the team’s. Newest first, at most 200.' })
  @Get()
  @ApiResponse({ status: 200, description: 'Requests with their dates and what the caller may do', standardSchema: DayOffRequest.array() })
  list(@CurrentMember() member: Member, @Query({ schema: DaysOffQuery }) query: DaysOffQuery): Promise<DayOffRequest[]> {
    return this.listDaysOff.execute(member, query);
  }

  @ApiOperation({
    summary: 'Ask for days off, or set them for a member',
    description: 'Without memberId: for yourself. 1–14 whole dates, today to 365 days ahead (business calendar). The Owner’s own, and days set by someone who may approve them, apply at once; others wait for approval.',
  })
  @Post()
  @Idempotent()
  @ApiResponse({ status: 201, description: 'Pending, or approved at once', standardSchema: DayOffRequest })
  @ApiResponse({ status: 403, description: WHO_DECIDES })
  @ApiResponse({ status: 404, description: 'No such member in this team' })
  @ApiResponse({ status: 422, description: 'DATE_OUT_OF_RANGE, DAY_OFF_EXISTS, DAY_HAS_JOBS' })
  create(@CurrentMember() member: Member, @Body({ schema: CreateDaysOffRequest }) body: CreateDaysOffRequest): Promise<DayOffRequest> {
    return this.requestDaysOff.execute(member, body);
  }

  @ApiOperation({ summary: 'Approve a pending days-off request' })
  @Post(':id/approve')
  @HttpCode(200)
  @Idempotent()
  @ApiResponse({ status: 200, description: 'Approved: the member is on leave those days', standardSchema: DayOffRequest })
  @ApiResponse({ status: 403, description: WHO_DECIDES })
  @ApiResponse({ status: 409, description: 'Changed meanwhile; reload' })
  @ApiResponse({ status: 422, description: 'NOT_PENDING, DAY_HAS_JOBS' })
  approve(@CurrentMember() member: Member, @Param('id', { schema: Id }) id: string): Promise<DayOffRequest> {
    return this.decideDaysOff.execute(member, id, 'approve');
  }

  @ApiOperation({ summary: 'Decline a pending days-off request' })
  @Post(':id/decline')
  @HttpCode(200)
  @Idempotent()
  @ApiResponse({ status: 200, description: 'Declined: its dates are free to ask for again', standardSchema: DayOffRequest })
  @ApiResponse({ status: 403, description: WHO_DECIDES })
  @ApiResponse({ status: 409, description: 'Changed meanwhile; reload' })
  @ApiResponse({ status: 422, description: 'NOT_PENDING' })
  decline(@CurrentMember() member: Member, @Param('id', { schema: Id }) id: string): Promise<DayOffRequest> {
    return this.decideDaysOff.execute(member, id, 'decline');
  }

  @ApiOperation({
    summary: 'Cancel days off',
    description: 'By the member or whoever may approve theirs. Pending: withdrawn. Approved: its dates from today on are removed; past dates stay.',
  })
  @Delete(':id')
  @Idempotent()
  @ApiResponse({ status: 200, description: 'The request after cancelling', standardSchema: DayOffRequest })
  @ApiResponse({ status: 403, description: 'Only the member or whoever may approve their days off' })
  @ApiResponse({ status: 409, description: 'Changed meanwhile; reload' })
  @ApiResponse({ status: 422, description: 'NOTHING_UPCOMING, REQUEST_CLOSED' })
  cancel(@CurrentMember() member: Member, @Param('id', { schema: Id }) id: string): Promise<DayOffRequest> {
    return this.cancelDaysOff.execute(member, id);
  }
}

/** P06 Team Schedule: one day for the team (Admins and the Owner). */
@ApiTags('provider')
@ApiBearerAuth()
@MemberRoute()
@Controller('provider/schedule')
export class TeamScheduleController {
  constructor(private readonly teamSchedule: TeamScheduleUseCase) {}

  @ApiOperation({
    summary: 'The team’s schedule for a day (Owner and Admins)',
    description: 'Everyone who takes jobs, plus the Owner always, Owner first: who is on leave and their jobs (from Phase 6), with the day’s hours.',
  })
  @Get()
  @ApiResponse({ status: 200, description: 'The day for the whole team', standardSchema: TeamSchedule })
  @ApiResponse({ status: 403, description: 'Operators can’t see the team schedule' })
  schedule(@CurrentMember() member: Member, @Query({ schema: TeamScheduleQuery }) query: TeamScheduleQuery): Promise<TeamSchedule> {
    return this.teamSchedule.execute(member, query);
  }
}
