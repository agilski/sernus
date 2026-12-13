import { Inject, Injectable } from '@nestjs/common';
import type {
  CreateDaysOffRequest,
  DayOffRequest as DayOffRequestView,
  DaysOffQuery,
  ProviderMemberRole,
  TeamSchedule,
  TeamScheduleQuery,
} from '@sernus/contracts';
import { assertCan, subjectOf } from '../../../shared/application/access/provider-policy.js';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { ConflictError, NotFoundError, RuleViolationError } from '../../../shared/domain/errors.js';
import { newId } from '../../../shared/domain/id.js';
import { localDate, weekdayOf } from '../../../shared/domain/zoned-time.js';
import { DayOffRequest, mayManage, type Person } from '../domain/day-off-request.js';
import { takesJobs, type TeamMemberProps } from '../domain/member.js';
import type { Member } from './business-editing.js';
import { ACCOUNT_NAMES, type AccountNames } from './ports/account-names.port.js';
import { CLOSED_DATES_REPOSITORY, type ClosedDatesRepository } from './ports/closed-dates.repository.js';
import { DAY_OFF_REPOSITORY, type DayOffRepository } from './ports/day-off.repository.js';
import { assertNoneStranded } from './held-bookings.js';
import { HELD_BOOKINGS, type HeldBookings } from './ports/held-bookings.port.js';
import { MEMBER_JOBS, type MemberJobs } from './ports/member-jobs.port.js';
import { PROVIDER_ORG_REPOSITORY, type ProviderOrgRepository } from './ports/provider-org.repository.js';
import { TEAM_REPOSITORY, type TeamRepository } from './ports/team.repository.js';

const ROLE_ORDER: Record<ProviderMemberRole, number> = { owner: 0, admin: 1, operator: 2 };
const person = (m: TeamMemberProps): Person => ({ memberId: m.id, userId: m.userId, role: m.role });

/** What every days-off use case needs: the team as people, the business's calendar, names. */
abstract class DaysOff {
  constructor(
    @Inject(TEAM_REPOSITORY) protected readonly team: TeamRepository,
    @Inject(DAY_OFF_REPOSITORY) protected readonly requests: DayOffRepository,
    @Inject(PROVIDER_ORG_REPOSITORY) protected readonly orgs: ProviderOrgRepository,
    @Inject(ACCOUNT_NAMES) protected readonly names: AccountNames,
    @Inject(CLOCK) protected readonly clock: Clock,
  ) {}

  /** The active team, and the caller among them (removed members have no access already). */
  protected async people(member: Member) {
    const team = await this.team.listActive(member.orgId);
    const me = team.find((m) => m.userId === member.userId);
    if (!me) throw new NotFoundError('No such member');
    return { team, me: person(me), byId: new Map(team.map((m) => [m.id, person(m)])) };
  }

  /** Today on the business's calendar, and its zone. */
  protected async calendar(orgId: string) {
    const org = await this.orgs.get(orgId);
    if (!org) throw new NotFoundError('No such business');
    const { timeZone } = org.snapshot();
    return { timeZone, today: localDate(this.clock.now(), timeZone) };
  }

  /** A request of the business whose member is still in the team. */
  protected async load(member: Member, id: string) {
    const request = await this.requests.get(member.orgId, id);
    const people = await this.people(member);
    const owner = request ? people.byId.get(request.memberId) : undefined;
    if (!request || !owner) throw new NotFoundError('No such days-off request');
    return { request, member: owner, ...people };
  }

  protected async save(request: DayOffRequest) {
    if (!(await this.requests.save(request))) throw new ConflictError('This request was just changed; reload');
  }

  protected async views(list: readonly DayOffRequest[], me: Person, byId: Map<string, Person>, today: string): Promise<DayOffRequestView[]> {
    const users = list.flatMap((r) => {
      const p = r.snapshot();
      return [byId.get(p.memberId)?.userId, p.requestedBy, p.decidedBy].filter((u): u is string => !!u);
    });
    const names = await this.names.namesOf([...new Set(users)]);
    return list.map((r) => {
      const p = r.snapshot();
      const member = byId.get(p.memberId)!;
      const manages = mayManage(me, member);
      const upcoming = p.days.some((d) => d.cancelledAt === null && d.date >= today);
      return {
        id: p.id,
        memberId: p.memberId,
        memberName: names.get(member.userId) ?? null,
        status: p.status,
        days: p.days.map((d) => ({ date: d.date, cancelled: d.cancelledAt !== null })),
        requestedBy: p.requestedBy,
        requestedByName: names.get(p.requestedBy) ?? null,
        requestedAt: p.requestedAt.toISOString(),
        decidedBy: p.decidedBy,
        decidedByName: p.decidedBy ? (names.get(p.decidedBy) ?? null) : null,
        decidedAt: p.decidedAt?.toISOString() ?? null,
        canDecide: p.status === 'pending' && manages && me.userId !== member.userId,
        canCancel: (p.status === 'pending' || (p.status === 'approved' && upcoming)) && (manages || me.userId === member.userId),
      };
    });
  }
}

const assertNoJobs = async (jobs: MemberJobs, orgId: string, request: DayOffRequest, timeZone: string) => {
  const busy = await jobs.datesWithJobs(orgId, request.memberId, request.openDates(), timeZone);
  if (busy.length > 0) throw new RuleViolationError('DAY_HAS_JOBS', 'Reassign the jobs on these dates first', { dates: busy });
};

/** Approved days off take the member away from held bookings those days. */
const assertLeaveFits = (held: HeldBookings, orgId: string, request: DayOffRequest) =>
  assertNoneStranded(held, orgId, { daysOff: request.leaveDates().map((date) => ({ memberId: request.memberId, date })) });

/** TM-10: ask for days off, or set them for someone you may approve them for. */
@Injectable()
export class RequestDaysOffUseCase extends DaysOff {
  constructor(
    @Inject(TEAM_REPOSITORY) team: TeamRepository,
    @Inject(DAY_OFF_REPOSITORY) requests: DayOffRepository,
    @Inject(MEMBER_JOBS) private readonly jobs: MemberJobs,
    @Inject(HELD_BOOKINGS) private readonly held: HeldBookings,
    @Inject(PROVIDER_ORG_REPOSITORY) orgs: ProviderOrgRepository,
    @Inject(ACCOUNT_NAMES) names: AccountNames,
    @Inject(CLOCK) clock: Clock,
  ) {
    super(team, requests, orgs, names, clock);
  }

  async execute(member: Member, input: CreateDaysOffRequest): Promise<DayOffRequestView> {
    const { me, byId } = await this.people(member);
    const target = input.memberId ? byId.get(input.memberId) : me;
    if (!target) throw new NotFoundError('No such member');
    const { timeZone, today } = await this.calendar(member.orgId);
    const request = DayOffRequest.create({ id: newId(), orgId: member.orgId, by: me, member: target, dates: input.dates, today, now: this.clock.now() });
    await assertNoJobs(this.jobs, member.orgId, request, timeZone);
    if (request.status === 'approved') await assertLeaveFits(this.held, member.orgId, request);
    if ((await this.requests.create(request)) === 'date_taken') {
      throw new RuleViolationError('DAY_OFF_EXISTS', 'Some of these dates are already in another request');
    }
    return (await this.views([request], me, byId, today))[0]!;
  }
}

/** TM-11: the Owner decides anyone's (an Admin's own go to the Owner); an Admin decides Operators'. */
@Injectable()
export class DecideDaysOffUseCase extends DaysOff {
  constructor(
    @Inject(TEAM_REPOSITORY) team: TeamRepository,
    @Inject(DAY_OFF_REPOSITORY) requests: DayOffRepository,
    @Inject(MEMBER_JOBS) private readonly jobs: MemberJobs,
    @Inject(HELD_BOOKINGS) private readonly held: HeldBookings,
    @Inject(PROVIDER_ORG_REPOSITORY) orgs: ProviderOrgRepository,
    @Inject(ACCOUNT_NAMES) names: AccountNames,
    @Inject(CLOCK) clock: Clock,
  ) {
    super(team, requests, orgs, names, clock);
  }

  async execute(member: Member, id: string, decision: 'approve' | 'decline'): Promise<DayOffRequestView> {
    const { request, member: owner, me, byId } = await this.load(member, id);
    const { timeZone, today } = await this.calendar(member.orgId);
    request.decide(decision, me, owner, this.clock.now());
    if (decision === 'approve') {
      await assertNoJobs(this.jobs, member.orgId, request, timeZone);
      await assertLeaveFits(this.held, member.orgId, request);
    }
    await this.save(request);
    return (await this.views([request], me, byId, today))[0]!;
  }
}

/** TM-12: withdraw a pending request, or remove an approved one's upcoming dates (past ones stay). */
@Injectable()
export class CancelDaysOffUseCase extends DaysOff {
  async execute(member: Member, id: string): Promise<DayOffRequestView> {
    const { request, member: owner, me, byId } = await this.load(member, id);
    const { today } = await this.calendar(member.orgId);
    request.cancel(me, owner, this.clock.now(), today);
    await this.save(request);
    return (await this.views([request], me, byId, today))[0]!;
  }
}

/** Operators see their own requests; Admins and the Owner the team's (current members only). */
@Injectable()
export class ListDaysOffUseCase extends DaysOff {
  async execute(member: Member, query: DaysOffQuery): Promise<DayOffRequestView[]> {
    const { me, byId } = await this.people(member);
    const seesTeam = member.policy.can('read', subjectOf('TeamMember', { orgId: member.orgId, role: 'operator' }));
    const memberIds = !seesTeam ? [me.memberId] : query.memberId ? [query.memberId] : [...byId.keys()];
    const { today } = await this.calendar(member.orgId);
    const list = await this.requests.list(member.orgId, { memberIds: memberIds.filter((m) => byId.has(m)), status: query.status });
    return this.views(list, me, byId, today);
  }
}

/**
 * P06 Team Schedule (Admins and the Owner): one day for everyone who takes jobs, plus the Owner
 * always, Owner first. View only; jobs come from bookings (Phase 6).
 */
@Injectable()
export class TeamScheduleUseCase {
  constructor(
    @Inject(TEAM_REPOSITORY) private readonly team: TeamRepository,
    @Inject(DAY_OFF_REPOSITORY) private readonly requests: DayOffRepository,
    @Inject(MEMBER_JOBS) private readonly jobs: MemberJobs,
    @Inject(PROVIDER_ORG_REPOSITORY) private readonly orgs: ProviderOrgRepository,
    @Inject(CLOSED_DATES_REPOSITORY) private readonly closedDates: ClosedDatesRepository,
    @Inject(ACCOUNT_NAMES) private readonly names: AccountNames,
  ) {}

  async execute(member: Member, { date }: TeamScheduleQuery): Promise<TeamSchedule> {
    assertCan(member.policy, 'read', subjectOf('TeamMember', { orgId: member.orgId, role: 'operator' }));
    const org = await this.orgs.get(member.orgId);
    if (!org) throw new NotFoundError('No such business');
    const { timeZone, workingHours } = org.snapshot();
    const shown = (await this.team.listActive(member.orgId))
      .filter((m) => m.role === 'owner' || takesJobs(m))
      .toSorted((a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role] || a.joinedAt.getTime() - b.joinedAt.getTime());
    const ids = shown.map((m) => m.id);
    const [closed, leave, jobs, names] = await Promise.all([
      this.closedDates.list(member.orgId, date).then((list) => list.find((c) => c.date === date) ?? null),
      this.requests.onLeave(member.orgId, date).then((list) => new Set(list)),
      this.jobs.jobsOn(member.orgId, ids, date, timeZone),
      this.names.namesOf(shown.map((m) => m.userId)),
    ]);
    const open = workingHours.find((d) => d.weekday === weekdayOf(date));
    return {
      date,
      timeZone,
      hours: !closed && open ? { opens: open.opens, closes: open.closes } : null,
      closed: closed !== null || !open,
      closedReason: closed?.reason ?? null,
      members: shown.map((m) => ({
        memberId: m.id,
        name: names.get(m.userId) ?? null,
        role: m.role,
        onLeave: leave.has(m.id),
        jobs: jobs
          .filter((j) => j.memberId === m.id)
          .map((j) => ({ jobId: j.jobId, start: j.start.toISOString(), end: j.end.toISOString(), allDay: j.allDay })),
      })),
    };
  }
}
