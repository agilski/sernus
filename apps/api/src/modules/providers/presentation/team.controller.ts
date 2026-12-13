import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { Idempotent } from '@nestjs/idempotency';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  ActivityFilter,
  ChangeRoleRequest,
  CreateInviteRequest,
  Id,
  InvitePreview,
  InvitePreviewRequest,
  JoinTeamRequest,
  MemberActivity,
  ProviderBusiness,
  ProviderInvite,
  RemoveMemberQuery,
  TakesJobsRequest,
  TeamMember,
} from '@sernus/contracts';
import { AccountKind, CurrentUser, Public, type AuthUser } from '../../../shared/presentation/auth.js';
import { CurrentMember, MemberRoute, type Member } from '../../../shared/presentation/member.js';
import {
  ChangeRoleUseCase,
  CreateInviteUseCase,
  JoinTeamUseCase,
  ListInvitesUseCase,
  ListTeamUseCase,
  MemberActivityUseCase,
  PreviewInviteUseCase,
  RemoveMemberUseCase,
  ResendInviteUseCase,
  RevokeInviteUseCase,
  SetTakesJobsUseCase,
} from '../application/team.use-case.js';

const MINUTE = 60_000;
const ROLE_RULE = 'An Admin manages Operators only; only the Owner manages Admins';

/** P06 Team: members, invites, roles, removal and each member's activity (Admins and the Owner). */
@ApiTags('provider')
@ApiBearerAuth()
@MemberRoute()
@Controller('provider/team')
export class TeamController {
  constructor(
    private readonly listTeam: ListTeamUseCase,
    private readonly listInvites: ListInvitesUseCase,
    private readonly createInvite: CreateInviteUseCase,
    private readonly revokeInvite: RevokeInviteUseCase,
    private readonly resendInvite: ResendInviteUseCase,
    private readonly changeRole: ChangeRoleUseCase,
    private readonly removeMember: RemoveMemberUseCase,
    private readonly memberActivity: MemberActivityUseCase,
    private readonly setTakesJobs: SetTakesJobsUseCase,
  ) {}

  @ApiOperation({ summary: 'List team members (Owner and Admins)' })
  @Get()
  @ApiResponse({ status: 200, description: 'Active members, the Owner first', standardSchema: TeamMember.array() })
  members(@CurrentMember() member: Member): Promise<TeamMember[]> {
    return this.listTeam.execute(member);
  }

  @ApiOperation({ summary: 'List pending and expired invites', description: 'Each pending invite\'s code and link token show only to someone who may invite that role (an Admin doesn\'t see the codes of Admin invites).' })
  @Get('invites')
  @ApiResponse({ status: 200, description: 'Pending (with the code) and recently expired invites, newest first', standardSchema: ProviderInvite.array() })
  invites(@CurrentMember() member: Member): Promise<ProviderInvite[]> {
    return this.listInvites.execute(member);
  }

  @ApiOperation({ summary: 'Invite someone with a role', description: 'An Admin invites Operators; the Owner invites Admins and Operators. Share the link (`https://sernus.com/j#<linkToken>`) or the 6-character code. Single use, valid 7 days.' })
  @Post('invites')
  @Idempotent()
  @ApiResponse({ status: 201, description: 'A pending invite: share its code or link (valid 7 days, single use)', standardSchema: ProviderInvite })
  @ApiResponse({ status: 403, description: ROLE_RULE })
  @ApiResponse({ status: 422, description: 'TOO_MANY_INVITES' })
  invite(@CurrentMember() member: Member, @Body({ schema: CreateInviteRequest }) body: CreateInviteRequest): Promise<ProviderInvite> {
    return this.createInvite.execute(member, body);
  }

  @ApiOperation({ summary: 'Cancel a pending invite' })
  @Post('invites/:id/revoke')
  @HttpCode(204)
  @ApiResponse({ status: 204, description: 'Revoked: the code no longer works' })
  @ApiResponse({ status: 422, description: 'INVITE_NOT_PENDING' })
  async revoke(@CurrentMember() member: Member, @Param('id', { schema: Id }) id: string): Promise<void> {
    await this.revokeInvite.execute(member, id);
  }

  @ApiOperation({ summary: 'Send an expired invite again', description: 'Makes a new invite (new code and link) with the same role and retires the expired one.' })
  @Post('invites/:id/resend')
  @Idempotent()
  @ApiResponse({ status: 201, description: 'A new invite with the same role; the expired one is retired', standardSchema: ProviderInvite })
  @ApiResponse({ status: 422, description: 'INVITE_NOT_EXPIRED, TOO_MANY_INVITES' })
  resend(@CurrentMember() member: Member, @Param('id', { schema: Id }) id: string): Promise<ProviderInvite> {
    return this.resendInvite.execute(member, id);
  }

  @ApiOperation({ summary: 'Change a member\'s role (Owner)', description: 'Making an Admin an Operator also cancels the pending Operator invites, since an Admin could see their codes.' })
  @Put('members/:id/role')
  @HttpCode(204)
  @ApiResponse({ status: 204, description: 'Role changed (logged)' })
  @ApiResponse({ status: 403, description: 'Only the Owner changes roles' })
  @ApiResponse({ status: 422, description: 'OWNER_STAYS, NOT_YOURSELF, BOOKINGS_NEED_MEMBER (details.bookingIds: held or assigned bookings)' })
  async role(@CurrentMember() member: Member, @Param('id', { schema: Id }) id: string, @Body({ schema: ChangeRoleRequest }) body: ChangeRoleRequest): Promise<void> {
    await this.changeRole.execute(member, id, body);
  }

  @ApiOperation({
    summary: 'Turn Takes jobs on or off for the Owner or an Admin',
    description: 'Whether customers can book their time (free slots count members who take jobs). The Owner sets it for themselves or an Admin; an Admin for themselves. Operators always take jobs.',
  })
  @Put('members/:id/takes-jobs')
  @HttpCode(204)
  @ApiResponse({ status: 204, description: 'Saved' })
  @ApiResponse({ status: 403, description: 'Only the Owner sets it for someone else' })
  @ApiResponse({ status: 422, description: 'OPERATORS_TAKE_JOBS, BOOKINGS_NEED_MEMBER (details.bookingIds: held or assigned bookings)' })
  async takesJobs(@CurrentMember() member: Member, @Param('id', { schema: Id }) id: string, @Body({ schema: TakesJobsRequest }) body: TakesJobsRequest): Promise<void> {
    await this.setTakesJobs.execute(member, id, body);
  }

  @ApiOperation({
    summary: 'Remove a member',
    description:
      'Access ends on their next request. Removing an Admin also cancels the pending Operator invites, since an Admin could see their codes. Their upcoming jobs all move to `replacementMemberId`; not while they are on a job.',
  })
  @Delete('members/:id')
  @HttpCode(204)
  @ApiResponse({ status: 204, description: 'Removed: access ends at once' })
  @ApiResponse({ status: 403, description: ROLE_RULE })
  @ApiResponse({ status: 422, description: 'OWNER_STAYS, NOT_YOURSELF, MEMBER_ON_JOB, REPLACEMENT_NEEDED, REPLACEMENT_UNAVAILABLE, BOOKINGS_NEED_MEMBER (details.bookingIds)' })
  async remove(@CurrentMember() member: Member, @Param('id', { schema: Id }) id: string, @Query({ schema: RemoveMemberQuery }) query: RemoveMemberQuery): Promise<void> {
    await this.removeMember.execute(member, id, query.replacementMemberId);
  }

  @ApiOperation({ summary: 'A member\'s activity log' })
  @Get('members/:id/activity')
  @ApiResponse({ status: 200, description: 'Newest first; job lines (assigned, unassigned) carry the booking', standardSchema: MemberActivity.array() })
  activity(@CurrentMember() member: Member, @Param('id', { schema: Id }) id: string, @Query({ schema: ActivityFilter }) query: ActivityFilter): Promise<MemberActivity[]> {
    return this.memberActivity.execute(member, id, query.filter);
  }
}

/**
 * Before and at joining (P10 Join Team), with the link token (from `https://sernus.com/j#<token>`)
 * or the typed code. Both are secrets, so they travel in the body (never in a URL that request
 * logs would keep), and both routes are tightly rate limited.
 */
@ApiTags('provider')
@Controller('invites')
export class InvitesController {
  constructor(
    private readonly previewInvite: PreviewInviteUseCase,
    private readonly joinTeam: JoinTeamUseCase,
  ) {}

  @ApiOperation({ summary: 'Preview an invite before joining (no log in)', description: 'Send the link token (`{ token }`) or the typed code (`{ code }`). Wrong typed codes from everyone share one hourly budget; once it is spent, typed codes pause (429 `INVITE_LOOKUPS_PAUSED`) but links keep working.' })
  @Post('preview')
  @Public()
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: MINUTE } })
  @ApiResponse({ status: 200, description: 'The business, role, inviter and whether it can still be used', standardSchema: InvitePreview })
  @ApiResponse({ status: 404, description: 'No invite with this link token or code' })
  preview(@Body({ schema: InvitePreviewRequest }) body: InvitePreviewRequest): Promise<InvitePreview> {
    return this.previewInvite.execute(body);
  }

  @ApiOperation({ summary: 'Join a team with an invite', description: 'For a staff account in no team. Send the link token or the code, as for the preview.' })
  @Post('join')
  @AccountKind('staff')
  @ApiBearerAuth()
  @HttpCode(200)
  @Idempotent()
  @Throttle({ default: { limit: 10, ttl: MINUTE } })
  @ApiResponse({ status: 200, description: 'Joined with the invite’s role', standardSchema: ProviderBusiness })
  @ApiResponse({ status: 404, description: 'No invite with this link token or code' })
  @ApiResponse({ status: 422, description: 'INVITE_EXPIRED, INVITE_USED, INVITE_REVOKED, ALREADY_IN_TEAM' })
  join(@CurrentUser() user: AuthUser, @Body({ schema: JoinTeamRequest }) body: JoinTeamRequest): Promise<ProviderBusiness> {
    return this.joinTeam.execute(user, body);
  }
}
