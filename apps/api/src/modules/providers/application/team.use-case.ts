import { Inject, Injectable } from '@nestjs/common';
import {
  InvitableRole,
  MAX_PENDING_INVITES,
  type ActivityFilter,
  type ChangeRoleRequest,
  type CreateInviteRequest,
  type InvitePreview,
  type InviteSecret,
  type JoinTeamRequest,
  type MemberActivity,
  type ProviderBusiness,
  type ProviderInvite,
  type ProviderMemberRole,
  type TakesJobsRequest,
  type TeamMember,
} from '@sernus/contracts';
import { assertCan, policyFor, subjectOf } from '../../../shared/application/access/provider-policy.js';
import type { AuthUser } from '../../../shared/application/auth-user.js';
import { JOB_TRANSFERS, type JobTransfers } from '../../../shared/application/access/job-transfers.port.js';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { UNIT_OF_WORK, type UnitOfWork } from '../../../shared/application/unit-of-work.js';
import { ConflictError, ForbiddenError, NotFoundError, RuleViolationError, TooManyAttemptsError } from '../../../shared/domain/errors.js';
import { newId } from '../../../shared/domain/id.js';
import { Invite } from '../domain/invite.js';
import { takesJobs, type Member as TeamMemberEntity } from '../domain/member.js';
import type { Member } from './business-editing.js';
import { ACCOUNT_NAMES, type AccountNames } from './ports/account-names.port.js';
import { INVITE_CODES, type InviteCodes } from './ports/invite-codes.port.js';
import { INVITE_GUESS_BUDGET, type InviteGuessBudget } from './ports/invite-guess-budget.port.js';
import { INVITE_REPOSITORY, type CreateInviteResult, type InviteRepository } from './ports/invite.repository.js';
import { assertNoneStranded } from './held-bookings.js';
import { HELD_BOOKINGS, type HeldBookings } from './ports/held-bookings.port.js';
import { PROVIDER_ORG_REPOSITORY, type ProviderOrgRepository } from './ports/provider-org.repository.js';
import { TEAM_REPOSITORY, type InviteRevocation, type JobLine, type JobStep, type TeamRepository } from './ports/team.repository.js';

/** Expired invites stay on the Team page this long, to resend. */
const LIST_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
/** Tries before giving up on a free code (a collision is about 1 in 50 million per try at launch). */
const CODE_TRIES = 5;

/**
 * Finds the invite for its link token or typed code. A link token is too long to guess, so it
 * skips the budget and works while typed codes are paused. Every typed code takes from the shared
 * guess budget first and a right one gives it back, so only wrong codes use it up; paused for
 * everyone once the budget is spent (see InviteGuessBudget).
 */
async function findInvite(invites: InviteRepository, codes: InviteCodes, guesses: InviteGuessBudget, secret: InviteSecret): Promise<Invite> {
  if ('token' in secret) {
    const invite = await invites.findByLinkHash(codes.hash(secret.token));
    if (!invite) throw new NotFoundError('No such invite');
    return invite;
  }
  const code = secret.code;
  const ticket = await guesses.take();
  if (!ticket) throw new TooManyAttemptsError('INVITE_LOOKUPS_PAUSED', 'Too many wrong invite codes were tried; try again in an hour');
  const invite = await invites.findByCodeHash(codes.hash(code.toUpperCase()));
  if (!invite) throw new NotFoundError('No such invite');
  await guesses.giveBack(ticket);
  return invite;
}

const INVITABLE_ROLES = InvitableRole.options;

const tooMany = () => new RuleViolationError('TOO_MANY_INVITES', `At most ${MAX_PENDING_INVITES} pending invites`);
const invitable = (member: Member, role: ProviderMemberRole) => assertCan(member.policy, 'invite', subjectOf('TeamMember', { orgId: member.orgId, role }));

/** Shared by the invite use cases: making codes and showing invites. */
abstract class Invites {
  constructor(
    @Inject(INVITE_REPOSITORY) protected readonly invites: InviteRepository,
    @Inject(INVITE_CODES) protected readonly codes: InviteCodes,
    @Inject(CLOCK) protected readonly clock: Clock,
    @Inject(ACCOUNT_NAMES) protected readonly names: AccountNames,
  ) {}

  /**
   * The code shows only to someone who may manage invites of that role: an Admin sees that the
   * Owner invited an Admin, never the code (sharing it would add an Admin, which only the Owner may).
   */
  protected async views(list: readonly Invite[], member: Member): Promise<ProviderInvite[]> {
    const now = this.clock.now();
    const mayShare = (i: Invite) => member.policy.can('invite', subjectOf('TeamMember', { orgId: member.orgId, role: i.role }));
    const names = await this.names.namesOf(list.map((i) => i.createdBy));
    return list.map((i) => {
      const status = i.statusAt(now);
      return {
        id: i.id,
        role: i.role,
        status,
        code: status === 'pending' && mayShare(i) ? this.codes.open(i.codeSealed) : null,
        linkToken: status === 'pending' && mayShare(i) && i.linkSealed ? this.codes.open(i.linkSealed) : null,
        createdBy: i.createdBy,
        createdByName: names.get(i.createdBy) ?? null,
        createdAt: i.createdAt.toISOString(),
        expiresAt: i.expiresAt.toISOString(),
      };
    });
  }

  /** A new invite with a free code, saved by `save` (create or resend). */
  protected async withFreeCode<R extends string>(
    member: Member,
    role: Invite['role'],
    save: (invite: Invite) => Promise<R | CreateInviteResult>,
  ): Promise<Invite> {
    for (let i = 0; i < CODE_TRIES; i++) {
      const code = this.codes.generate();
      const linkToken = this.codes.generateLinkToken();
      const invite = Invite.create({
        id: newId(),
        orgId: member.orgId,
        role,
        createdBy: member.userId,
        now: this.clock.now(),
        codeHash: this.codes.hash(code),
        codeSealed: this.codes.seal(code),
        linkHash: this.codes.hash(linkToken),
        linkSealed: this.codes.seal(linkToken),
      });
      const result = await save(invite);
      if (result === 'saved') return invite;
      if (result === 'too_many') throw tooMany();
      if (result === 'inviter_changed') throw new ForbiddenError('You can no longer invite to this team; reload');
      if (result === 'conflict') throw new ConflictError('This invite was just changed; reload');
    }
    throw new Error('No free invite code after several tries');
  }

  protected async load(member: Member, inviteId: string): Promise<Invite> {
    const invite = await this.invites.get(member.orgId, inviteId);
    if (!invite) throw new NotFoundError('No such invite');
    return invite;
  }
}

/** TM-01: an Admin invites Operators; the Owner invites Admins and Operators. */
@Injectable()
export class CreateInviteUseCase extends Invites {
  async execute(member: Member, input: CreateInviteRequest): Promise<ProviderInvite> {
    invitable(member, input.role);
    const invite = await this.withFreeCode(member, input.role, (i) => this.invites.create(i, MAX_PENDING_INVITES, this.clock.now(), { userId: member.userId, role: member.role }));
    return (await this.views([invite], member))[0]!;
  }
}

/** P06 Invited: pending (with the code to copy) and recently expired invites. */
@Injectable()
export class ListInvitesUseCase extends Invites {
  async execute(member: Member): Promise<ProviderInvite[]> {
    assertCan(member.policy, 'read', subjectOf('TeamMember', { orgId: member.orgId, role: 'operator' }));
    return this.views(await this.invites.listOpen(member.orgId, new Date(this.clock.now().getTime() - LIST_WINDOW_MS)), member);
  }
}

/** TM-05. */
@Injectable()
export class RevokeInviteUseCase extends Invites {
  async execute(member: Member, inviteId: string): Promise<void> {
    const invite = await this.load(member, inviteId);
    invitable(member, invite.role);
    invite.revoke(this.clock.now());
    if (!(await this.invites.saveRevoke(invite))) throw new RuleViolationError('INVITE_NOT_PENDING', 'Only a pending invite can be cancelled');
  }
}

/** TM-03: an expired invite is sent again as a new code with the same role. */
@Injectable()
export class ResendInviteUseCase extends Invites {
  async execute(member: Member, inviteId: string): Promise<ProviderInvite> {
    const old = await this.load(member, inviteId);
    invitable(member, old.role);
    old.retireForResend(this.clock.now());
    const fresh = await this.withFreeCode(member, old.role, (i) => this.invites.resend(old, i, MAX_PENDING_INVITES, this.clock.now(), { userId: member.userId, role: member.role }));
    return (await this.views([fresh], member))[0]!;
  }
}

/** P10 Join Team: what the invite screen shows before the invitee signs up (public, rate limited). */
@Injectable()
export class PreviewInviteUseCase {
  constructor(
    @Inject(INVITE_REPOSITORY) private readonly invites: InviteRepository,
    @Inject(INVITE_CODES) private readonly codes: InviteCodes,
    @Inject(INVITE_GUESS_BUDGET) private readonly guesses: InviteGuessBudget,
    @Inject(PROVIDER_ORG_REPOSITORY) private readonly orgs: ProviderOrgRepository,
    @Inject(ACCOUNT_NAMES) private readonly names: AccountNames,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(secret: InviteSecret): Promise<InvitePreview> {
    const invite = await findInvite(this.invites, this.codes, this.guesses, secret);
    const org = await this.orgs.get(invite.orgId);
    if (!org) throw new NotFoundError('No such invite');
    const names = await this.names.namesOf([invite.createdBy]);
    return {
      businessName: org.name,
      role: invite.role,
      inviterName: names.get(invite.createdBy) ?? null,
      status: invite.statusAt(this.clock.now()),
      expiresAt: invite.expiresAt.toISOString(),
    };
  }
}

/** TM-02: a staff account in no team joins with the code, in the role the inviter picked. */
@Injectable()
export class JoinTeamUseCase {
  constructor(
    @Inject(INVITE_REPOSITORY) private readonly invites: InviteRepository,
    @Inject(INVITE_CODES) private readonly codes: InviteCodes,
    @Inject(INVITE_GUESS_BUDGET) private readonly guesses: InviteGuessBudget,
    @Inject(PROVIDER_ORG_REPOSITORY) private readonly orgs: ProviderOrgRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(user: AuthUser, input: JoinTeamRequest): Promise<ProviderBusiness> {
    const invite = await findInvite(this.invites, this.codes, this.guesses, input);
    const org = await this.orgs.get(invite.orgId);
    if (!org) throw new NotFoundError('No such invite');
    const member = invite.accept({ memberId: newId(), userId: user.userId, now: this.clock.now() });
    const result = await this.invites.join(invite, member);
    if (result === 'already_in_team') throw new RuleViolationError('ALREADY_IN_TEAM', 'This account is already in a provider team; ask its Owner to remove you first');
    if (result === 'invite_gone') throw new RuleViolationError('INVITE_USED', 'This invite was just used or cancelled');
    return { id: org.id, name: org.name, status: org.status, categoryId: org.categoryId, role: member.role };
  }
}

const ROLE_ORDER: Record<ProviderMemberRole, number> = { owner: 0, admin: 1, operator: 2 };

/** P06 Team: Admins and the Owner. */
@Injectable()
export class ListTeamUseCase {
  constructor(
    @Inject(TEAM_REPOSITORY) private readonly team: TeamRepository,
    @Inject(ACCOUNT_NAMES) private readonly names: AccountNames,
  ) {}

  async execute(member: Member): Promise<TeamMember[]> {
    assertCan(member.policy, 'read', subjectOf('TeamMember', { orgId: member.orgId, role: 'operator' }));
    const members = await this.team.listActive(member.orgId);
    const names = await this.names.namesOf(members.map((m) => m.userId));
    return members
      .toSorted((a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role] || a.joinedAt.getTime() - b.joinedAt.getTime())
      .map((m) => ({
        id: m.id,
        userId: m.userId,
        name: names.get(m.userId) ?? null,
        role: m.role,
        status: m.status,
        joinedAt: m.joinedAt.toISOString(),
        isYou: m.userId === member.userId,
        takesJobs: takesJobs(m),
      }));
  }
}

const loadMember = async (team: TeamRepository, member: Member, memberId: string): Promise<TeamMemberEntity> => {
  const target = await team.get(member.orgId, memberId);
  if (!target) throw new NotFoundError('No such member');
  return target;
};

/** Roles whose pending invite codes someone with `role` sees on the Team page (who may invite them). */
const codesSeenBy = (orgId: string, role: ProviderMemberRole | null): InvitableRole[] => {
  if (!role) return [];
  const policy = policyFor({ userId: '', orgId, role });
  return INVITABLE_ROLES.filter((r) => policy.can('invite', subjectOf('TeamMember', { orgId, role: r })));
};

/**
 * Saves a removal or role change. Codes the member could see but no longer may (a removed or
 * demoted Admin saw every pending Operator code) are revoked with it, so nobody walks back in
 * with a code they saw; the Owner sends new invites.
 */
/** A member who took jobs and no longer would (removed, role changed, Takes jobs off) mustn't leave held bookings with nobody. */
const assertStillCovered = async (held: HeldBookings, orgId: string, before: boolean, target: TeamMemberEntity) => {
  const p = target.snapshot();
  if (before && (p.removedAt !== null || !takesJobs(p))) await assertNoneStranded(held, orgId, { withoutMembers: [p.id] });
};

/**
 * 6.4: someone who stops taking jobs (role change, Takes jobs off) can't keep jobs assigned to
 * them: BOOKINGS_NEED_MEMBER until those are reassigned (removal moves them to a replacement instead).
 */
const assertNoJobsLeft = async (transfers: JobTransfers, orgId: string, before: boolean, target: TeamMemberEntity) => {
  const p = target.snapshot();
  if (!before || takesJobs(p)) return;
  const { upcoming, started } = await transfers.jobsOf(orgId, p.id);
  const bookingIds = [...started, ...upcoming];
  if (bookingIds.length > 0) throw new RuleViolationError('BOOKINGS_NEED_MEMBER', 'This member still has jobs; reassign them first', { bookingIds });
};

const saveOrConflict = async (team: TeamRepository, target: TeamMemberEntity, loadedRole: ProviderMemberRole, now: Date) => {
  const { orgId, removedAt, role } = target.snapshot();
  const after = codesSeenBy(orgId, removedAt ? null : role);
  const revoke: InviteRevocation = { roles: codesSeenBy(orgId, loadedRole).filter((r) => !after.includes(r)), at: now };
  if (!(await team.save(target, loadedRole, revoke))) throw new ConflictError('This member was just changed; reload the team');
};

/** TM-07: the Owner changes an Admin or Operator's role. */
@Injectable()
export class ChangeRoleUseCase {
  constructor(
    @Inject(TEAM_REPOSITORY) private readonly team: TeamRepository,
    @Inject(HELD_BOOKINGS) private readonly held: HeldBookings,
    @Inject(JOB_TRANSFERS) private readonly transfers: JobTransfers,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(member: Member, memberId: string, input: ChangeRoleRequest): Promise<void> {
    const target = await loadMember(this.team, member, memberId);
    const loadedRole = target.role;
    assertCan(member.policy, 'change_role', subjectOf('TeamMember', { orgId: member.orgId, role: loadedRole }));
    const now = this.clock.now();
    const tookJobs = takesJobs(target.snapshot());
    if (!target.changeRole(input.role, { by: member.userId, now })) return;
    await assertNoJobsLeft(this.transfers, member.orgId, tookJobs, target);
    await assertStillCovered(this.held, member.orgId, tookJobs, target);
    await saveOrConflict(this.team, target, loadedRole, now);
  }
}

/**
 * 5.1 Takes jobs: whether customers can book the Owner's or an Admin's time. The Owner sets it for
 * themselves or an Admin; an Admin for themselves only. Operators always take jobs.
 */
@Injectable()
export class SetTakesJobsUseCase {
  constructor(
    @Inject(TEAM_REPOSITORY) private readonly team: TeamRepository,
    @Inject(HELD_BOOKINGS) private readonly held: HeldBookings,
    @Inject(JOB_TRANSFERS) private readonly transfers: JobTransfers,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(member: Member, memberId: string, input: TakesJobsRequest): Promise<void> {
    assertCan(member.policy, 'read', subjectOf('TeamMember', { orgId: member.orgId, role: 'operator' }));
    const target = await loadMember(this.team, member, memberId);
    const self = target.userId === member.userId;
    const allowed = member.role === 'owner' ? self || target.role === 'admin' : member.role === 'admin' && self;
    if (!allowed && target.role !== 'operator') throw new ForbiddenError('Only the Owner sets this for someone else');
    const loadedRole = target.role;
    const tookJobs = takesJobs(target.snapshot());
    if (!target.setTakesJobs(input.takesJobs)) return;
    await assertNoJobsLeft(this.transfers, member.orgId, tookJobs, target);
    await assertStillCovered(this.held, member.orgId, tookJobs, target);
    await saveOrConflict(this.team, target, loadedRole, this.clock.now());
  }
}

/**
 * An Admin removes Operators; the Owner removes Admins and Operators. Access ends at once.
 * 6.4 (decided 2026-12-13): not while they have a job On the way or On progress (MEMBER_ON_JOB);
 * their upcoming jobs all move to one replacement (REPLACEMENT_NEEDED without one), in the same
 * transaction as the removal.
 */
@Injectable()
export class RemoveMemberUseCase {
  constructor(
    @Inject(TEAM_REPOSITORY) private readonly team: TeamRepository,
    @Inject(HELD_BOOKINGS) private readonly held: HeldBookings,
    @Inject(JOB_TRANSFERS) private readonly transfers: JobTransfers,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(member: Member, memberId: string, replacementMemberId?: string): Promise<void> {
    const target = await loadMember(this.team, member, memberId);
    const loadedRole = target.role;
    assertCan(member.policy, 'remove', subjectOf('TeamMember', { orgId: member.orgId, role: loadedRole }));
    const { upcoming, started } = await this.transfers.jobsOf(member.orgId, memberId);
    if (started.length > 0) throw new RuleViolationError('MEMBER_ON_JOB', 'This member is on a job; remove them once it is finished', { bookingIds: started });
    if (upcoming.length > 0 && !replacementMemberId) {
      throw new RuleViolationError('REPLACEMENT_NEEDED', 'This member has upcoming jobs; choose who takes them', { bookingIds: upcoming });
    }
    await this.uow.run(async () => {
      if (upcoming.length > 0) await this.transfers.transfer({ orgId: member.orgId, fromMemberId: memberId, toMemberId: replacementMemberId!, by: member.userId });
      const now = this.clock.now();
      const tookJobs = takesJobs(target.snapshot());
      target.remove({ by: member.userId, now });
      await assertStillCovered(this.held, member.orgId, tookJobs, target);
      await saveOrConflict(this.team, target, loadedRole, now);
    });
  }
}

const JOB_KINDS: ReadonlySet<MemberActivity['kind']> = new Set(['job_assigned', 'job_unassigned', 'trip_started', 'job_started', 'evidence_added', 'finished']);
const categoryOf = (kind: MemberActivity['kind']): MemberActivity['category'] => (JOB_KINDS.has(kind) ? 'job' : 'account');

/** TM-14: a member's activity, newest first: account lines, and job lines from 6.4. */
@Injectable()
export class MemberActivityUseCase {
  constructor(
    @Inject(TEAM_REPOSITORY) private readonly team: TeamRepository,
    @Inject(ACCOUNT_NAMES) private readonly names: AccountNames,
  ) {}

  async execute(member: Member, memberId: string, filter: ActivityFilter['filter']): Promise<MemberActivity[]> {
    assertCan(member.policy, 'read', subjectOf('TeamMember', { orgId: member.orgId, role: 'operator' }));
    if (!(await this.team.exists(member.orgId, memberId))) throw new NotFoundError('No such member');
    const all = await this.team.activity(member.orgId, memberId);
    const lines = filter === 'all' ? all : all.filter((l) => categoryOf(l.kind) === (filter === 'jobs' ? 'job' : 'account'));
    const names = await this.names.namesOf(lines.flatMap((l) => (l.actorId ? [l.actorId] : [])));
    return lines.map((l) => ({
      id: l.id,
      kind: l.kind,
      category: categoryOf(l.kind),
      actorId: l.actorId,
      actorName: l.actorId ? (names.get(l.actorId) ?? null) : null,
      role: l.role,
      previousRole: l.previousRole,
      dates: l.dates,
      bookingId: l.bookingId,
      at: l.at.toISOString(),
    }));
  }
}

/**
 * 6.4, on dispatch's OperatorAssigned: "job assigned" in the new member's log, "job unassigned"
 * in the log of whoever had it (idempotent: the outbox delivers at least once).
 */
@Injectable()
export class RecordJobActivityUseCase {
  constructor(@Inject(TEAM_REPOSITORY) private readonly team: TeamRepository) {}

  async execute(event: { orgId: string; bookingId: string; memberId: string; previousMemberId: string | null; assignedBy: string }, at: Date): Promise<void> {
    const { orgId, bookingId, memberId, previousMemberId, assignedBy } = event;
    const line = (who: string, kind: JobLine['kind']): JobLine => ({ orgId, memberId: who, kind, actorId: assignedBy, bookingId, at });
    await this.team.recordJobLines([...(previousMemberId ? [line(previousMemberId, 'job_unassigned')] : []), line(memberId, 'job_assigned')]);
  }
}

/**
 * A step a member took on a job (On the way, On progress, a photo added) goes in that member's log. The event names
 * the user; a user no longer in the team gets no line. At least once: the same line twice is written once.
 */
@Injectable()
export class RecordJobStepUseCase {
  constructor(@Inject(TEAM_REPOSITORY) private readonly team: TeamRepository) {}

  /** The step a booking status change stands for, or null: only a member starting the trip or the job, or finishing it. */
  static stepOf(change: { to: string; actorKind: string }): JobStep | null {
    if (change.actorKind !== 'member') return null;
    if (change.to === 'on_the_way') return 'trip_started';
    if (change.to === 'on_progress') return 'job_started';
    if (change.to === 'finished') return 'finished';
    return null;
  }

  async execute(step: { orgId: string; bookingId: string; actorId: string; kind: JobStep }, at: Date): Promise<void> {
    const member = (await this.team.listActive(step.orgId)).find((m) => m.userId === step.actorId);
    if (!member) return;
    await this.team.recordJobLines([{ orgId: step.orgId, memberId: member.id, kind: step.kind, actorId: step.actorId, bookingId: step.bookingId, at }]);
  }
}
