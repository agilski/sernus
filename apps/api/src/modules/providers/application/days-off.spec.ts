import type { ProviderMemberRole } from '@sernus/contracts';
import { describe, expect, it } from 'vitest';
import { FakeHeldBookings, FakeMemberJobs, InMemoryDaysOff } from '../../../../test/fakes/days-off.fakes.js';
import { FakeClock } from '../../../../test/fakes/identity.fakes.js';
import { InMemoryClosedDates, InMemoryProviderOrgs } from '../../../../test/fakes/providers.fakes.js';
import { FakeAccountNames, InMemoryTeam } from '../../../../test/fakes/team.fakes.js';
import { policyFor } from '../../../shared/application/access/provider-policy.js';
import { ConflictError, ForbiddenError, NotFoundError } from '../../../shared/domain/errors.js';
import { ProviderOrg } from '../domain/provider-org.js';
import { CancelDaysOffUseCase, DecideDaysOffUseCase, ListDaysOffUseCase, RequestDaysOffUseCase, TeamScheduleUseCase } from './days-off.use-case.js';

// Sunday 13 Dec 2026, 10:00 in Jakarta.
const T0 = new Date('2026-12-13T03:00:00.000Z');
const id = (n: number) => `0193a1b2-0000-7000-8000-${String(n).padStart(12, '0')}`;
const ORG = id(1);
const OTHER_ORG = id(2);
const MON = '2026-12-14';
const TUE = '2026-12-15';

const rule = (code: string) => expect.objectContaining({ kind: 'rule_violation', code });

const setup = () => {
  const orgs = new InMemoryProviderOrgs();
  const team = new InMemoryTeam(orgs);
  const names = new FakeAccountNames();
  const daysOff = new InMemoryDaysOff();
  const jobs = new FakeMemberJobs();
  const closed = new InMemoryClosedDates();
  const held = new FakeHeldBookings();
  const clock = new FakeClock(T0);
  const business = (orgId: string, ownerN: number) => {
    const { org, owner } = ProviderOrg.start({ orgId, memberId: id(ownerN + 100), userId: id(ownerN), now: T0 });
    orgs.orgs.set(orgId, org);
    orgs.members.push({ ...owner, takesJobs: true });
    return owner;
  };
  const owner = business(ORG, 901);
  business(OTHER_ORG, 951);
  const add = (n: number, role: ProviderMemberRole, takesJobs = false, orgId = ORG) => {
    const m = { id: id(n + 100), orgId, userId: id(n), role, joinedAt: new Date(T0.getTime() + n), removedAt: null as Date | null, takesJobs };
    orgs.members.push(m);
    return m;
  };
  const admin = add(902, 'admin');
  const admin2 = add(903, 'admin', true);
  const operator = add(904, 'operator');
  const operator2 = add(905, 'operator');
  for (const [n, name] of [[901, 'Budi'], [902, 'Sari'], [903, 'Rina'], [904, 'Andi'], [905, 'Joko']] as const) names.names.set(id(n), name);
  const as = (m: { userId: string; orgId: string; role: ProviderMemberRole }) => {
    const context = { userId: m.userId, orgId: m.orgId, role: m.role };
    return { ...context, policy: policyFor(context) };
  };
  return {
    orgs,
    daysOff,
    jobs,
    closed,
    held,
    clock,
    ids: { owner, admin, admin2, operator, operator2 },
    owner: as(owner),
    admin: as(admin),
    admin2: as(admin2),
    operator: as(operator),
    operator2: as(operator2),
    as,
    add,
    request: new RequestDaysOffUseCase(team, daysOff, jobs, held, orgs, names, clock),
    decide: new DecideDaysOffUseCase(team, daysOff, jobs, held, orgs, names, clock),
    cancel: new CancelDaysOffUseCase(team, daysOff, orgs, names, clock),
    list: new ListDaysOffUseCase(team, daysOff, orgs, names, clock),
    schedule: new TeamScheduleUseCase(team, daysOff, jobs, orgs, closed, names),
  };
};

describe('Requesting days off (TM-10)', () => {
  it('an Operator asks for their own: pending, with names and what the caller may do', async () => {
    const s = setup();
    const r = await s.request.execute(s.operator, { dates: [MON, TUE] });
    expect(r).toMatchObject({
      memberId: s.ids.operator.id,
      memberName: 'Andi',
      status: 'pending',
      days: [{ date: MON, cancelled: false }, { date: TUE, cancelled: false }],
      requestedBy: s.ids.operator.userId,
      requestedByName: 'Andi',
      requestedAt: T0.toISOString(),
      decidedBy: null,
      canDecide: false,
      canCancel: true,
    });
    expect(s.daysOff.events.map((e) => e.type)).toEqual(['DayOffRequested']);
  });

  it('an Admin sets an Operator’s days off: approved at once and logged', async () => {
    const s = setup();
    const r = await s.request.execute(s.admin, { memberId: s.ids.operator.id, dates: [MON] });
    expect(r).toMatchObject({ status: 'approved', decidedBy: s.ids.admin.userId, decidedByName: 'Sari', canDecide: false, canCancel: true });
    expect(s.daysOff.activity).toEqual([expect.objectContaining({ memberId: s.ids.operator.id, kind: 'days_off_set', dates: [MON] })]);
  });

  it('an Admin can’t set another Admin’s days off; an Operator can’t set anyone else’s', async () => {
    const s = setup();
    await expect(s.request.execute(s.admin, { memberId: s.ids.admin2.id, dates: [MON] })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(s.request.execute(s.operator, { memberId: s.ids.operator2.id, dates: [MON] })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('another business’s member, or a removed one, is not found', async () => {
    const s = setup();
    const other = s.add(960, 'operator', false, OTHER_ORG);
    await expect(s.request.execute(s.owner, { memberId: other.id, dates: [MON] })).rejects.toBeInstanceOf(NotFoundError);
    s.ids.operator2.removedAt = T0;
    await expect(s.request.execute(s.owner, { memberId: s.ids.operator2.id, dates: [MON] })).rejects.toBeInstanceOf(NotFoundError);
  });

  it('dates go by the business’s calendar: yesterday is out of range', async () => {
    const s = setup();
    await expect(s.request.execute(s.operator, { dates: ['2026-12-12'] })).rejects.toEqual(rule('DATE_OUT_OF_RANGE'));
    // 23:30 on Sunday in Jakarta is still Sunday there (16:30 UTC).
    s.clock.set(new Date('2026-12-13T16:30:00.000Z'));
    expect((await s.request.execute(s.operator, { dates: ['2026-12-13'] })).status).toBe('pending');
  });

  it('a date the member already holds (pending or approved) can’t be asked again; a withdrawn one can', async () => {
    const s = setup();
    const first = await s.request.execute(s.operator, { dates: [MON] });
    await expect(s.request.execute(s.operator, { dates: [TUE, MON] })).rejects.toEqual(rule('DAY_OFF_EXISTS'));
    await s.cancel.execute(s.operator, first.id);
    expect((await s.request.execute(s.operator, { dates: [MON] })).status).toBe('pending');
  });

  it('a day with a job can’t be taken off until the job is reassigned', async () => {
    const s = setup();
    s.jobs.jobs.push({ orgId: ORG, jobId: id(700), memberId: s.ids.operator.id, start: new Date('2026-12-15T02:00:00Z'), end: new Date('2026-12-15T04:00:00Z'), allDay: false });
    await expect(s.request.execute(s.owner, { memberId: s.ids.operator.id, dates: [MON, TUE] })).rejects.toEqual(rule('DAY_HAS_JOBS'));
    expect(s.daysOff.rows.size).toBe(0);
  });
});

describe('Approving and declining (TM-11)', () => {
  it('an Admin approves an Operator’s request; it is logged and raises DaysOffSet', async () => {
    const s = setup();
    const r = await s.request.execute(s.operator, { dates: [MON] });
    expect((await s.list.execute(s.admin, {})).find((x) => x.id === r.id)?.canDecide).toBe(true);
    const done = await s.decide.execute(s.admin, r.id, 'approve');
    expect(done).toMatchObject({ status: 'approved', decidedBy: s.ids.admin.userId, canDecide: false });
    expect(s.daysOff.events.map((e) => e.type)).toEqual(['DayOffRequested', 'DaysOffSet']);
  });

  it('an Admin’s own request goes to the Owner: another Admin can’t decide it', async () => {
    const s = setup();
    const r = await s.request.execute(s.admin, { dates: [MON] });
    expect((await s.list.execute(s.admin2, {})).find((x) => x.id === r.id)?.canDecide).toBe(false);
    await expect(s.decide.execute(s.admin2, r.id, 'approve')).rejects.toBeInstanceOf(ForbiddenError);
    expect((await s.decide.execute(s.owner, r.id, 'decline')).status).toBe('declined');
  });

  it('a job booked meanwhile blocks the approval', async () => {
    const s = setup();
    const r = await s.request.execute(s.operator, { dates: [MON] });
    s.jobs.jobs.push({ orgId: ORG, jobId: id(701), memberId: s.ids.operator.id, start: new Date('2026-12-14T01:00:00Z'), end: new Date('2026-12-14T02:00:00Z'), allDay: false });
    await expect(s.decide.execute(s.owner, r.id, 'approve')).rejects.toEqual(rule('DAY_HAS_JOBS'));
    expect((await s.decide.execute(s.owner, r.id, 'decline')).status).toBe('declined');
  });

  it('another business’s request is not found; a decided one can’t be decided again', async () => {
    const s = setup();
    const r = await s.request.execute(s.operator, { dates: [MON] });
    const otherOwner = s.as(s.orgs.members.find((m) => m.orgId === OTHER_ORG)!);
    await expect(s.decide.execute(otherOwner, r.id, 'approve')).rejects.toBeInstanceOf(NotFoundError);
    await s.decide.execute(s.owner, r.id, 'approve');
    await expect(s.decide.execute(s.owner, r.id, 'decline')).rejects.toEqual(rule('NOT_PENDING'));
  });
});

describe('Days off can’t leave a held booking with nobody (decided 2026-12-13)', () => {
  it('setting days off that strand a booking is refused, with the bookings named; a pending request isn’t checked', async () => {
    const s = setup();
    s.held.stranding = (change) => (change.daysOff?.some((d) => d.date === MON) ? ['booking-1'] : []);
    await expect(s.request.execute(s.owner, { memberId: s.ids.operator.id, dates: [MON, TUE] })).rejects.toEqual(
      expect.objectContaining({ code: 'BOOKINGS_NEED_MEMBER', details: { bookingIds: ['booking-1'] } }),
    );
    expect(s.held.asked[0]).toEqual({ orgId: ORG, change: { daysOff: [{ memberId: s.ids.operator.id, date: MON }, { memberId: s.ids.operator.id, date: TUE }] } });
    const asked = await s.request.execute(s.operator, { dates: [MON] });
    expect(asked.status).toBe('pending');
    expect(s.held.asked).toHaveLength(1);
    await expect(s.decide.execute(s.owner, asked.id, 'approve')).rejects.toEqual(expect.objectContaining({ code: 'BOOKINGS_NEED_MEMBER' }));
    expect((await s.decide.execute(s.owner, asked.id, 'decline')).status).toBe('declined');
  });
});

describe('Cancelling (TM-12)', () => {
  it('approved: upcoming dates are removed, past ones stay, and it is logged', async () => {
    const s = setup();
    const r = await s.request.execute(s.owner, { memberId: s.ids.operator.id, dates: [MON, TUE] });
    s.clock.set(new Date('2026-12-15T01:00:00.000Z')); // Tuesday 08:00 in Jakarta
    const after = await s.cancel.execute(s.operator, r.id);
    expect(after.days).toEqual([{ date: MON, cancelled: false }, { date: TUE, cancelled: true }]);
    expect(after.canCancel).toBe(false);
    expect(s.daysOff.activity.at(-1)).toMatchObject({ kind: 'days_off_cancelled', actorId: s.ids.operator.userId, dates: [TUE] });
  });

  it('someone who may not manage the member can’t cancel theirs', async () => {
    const s = setup();
    const r = await s.request.execute(s.owner, { memberId: s.ids.admin2.id, dates: [MON] });
    await expect(s.cancel.execute(s.admin, r.id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(s.cancel.execute(s.operator, r.id)).rejects.toBeInstanceOf(ForbiddenError);
    expect((await s.cancel.execute(s.admin2, r.id)).days[0]?.cancelled).toBe(true);
  });
});

describe('Listing days off', () => {
  it('an Operator sees only their own; Admins and the Owner see the team’s, newest first', async () => {
    const s = setup();
    const mine = await s.request.execute(s.operator, { dates: [MON] });
    s.clock.set(new Date(T0.getTime() + 60_000));
    const theirs = await s.request.execute(s.operator2, { dates: [MON] });
    expect((await s.list.execute(s.operator, {})).map((r) => r.id)).toEqual([mine.id]);
    expect((await s.list.execute(s.operator, { memberId: s.ids.operator2.id })).map((r) => r.id)).toEqual([mine.id]);
    expect((await s.list.execute(s.owner, {})).map((r) => r.id)).toEqual([theirs.id, mine.id]);
    expect((await s.list.execute(s.owner, { memberId: s.ids.operator2.id })).map((r) => r.id)).toEqual([theirs.id]);
    await s.decide.execute(s.admin, theirs.id, 'approve');
    expect((await s.list.execute(s.admin, { status: 'pending' })).map((r) => r.id)).toEqual([mine.id]);
  });
});

describe('Team schedule (P06)', () => {
  it('job takers and the Owner, Owner first, with leave and the day’s hours', async () => {
    const s = setup();
    await s.request.execute(s.owner, { memberId: s.ids.operator.id, dates: [MON] });
    await s.request.execute(s.operator2, { dates: [MON] }); // pending: not on leave yet
    s.jobs.jobs.push({ orgId: ORG, jobId: id(702), memberId: s.ids.operator2.id, start: new Date('2026-12-14T03:00:00Z'), end: new Date('2026-12-14T05:00:00Z'), allDay: false });
    const day = await s.schedule.execute(s.admin, { date: MON });
    expect(day).toMatchObject({ date: MON, timeZone: 'Asia/Jakarta', hours: { opens: '08:00', closes: '17:00' }, closed: false, closedReason: null });
    expect(day.members.map((m) => [m.name, m.role, m.onLeave, m.jobs.length])).toEqual([
      ['Budi', 'owner', false, 0],
      ['Rina', 'admin', false, 0],
      ['Andi', 'operator', true, 0],
      ['Joko', 'operator', false, 1],
    ]);
    expect(day.members[3]?.jobs[0]).toEqual({ jobId: id(702), start: '2026-12-14T03:00:00.000Z', end: '2026-12-14T05:00:00.000Z', allDay: false });
  });

  it('a closed date and a day without hours show as closed', async () => {
    const s = setup();
    await s.closed.put(ORG, { date: MON, reason: 'Holiday' });
    expect(await s.schedule.execute(s.owner, { date: MON })).toMatchObject({ closed: true, closedReason: 'Holiday', hours: null });
    expect(await s.schedule.execute(s.owner, { date: '2026-12-13' })).toMatchObject({ closed: true, closedReason: null, hours: null });
  });

  it('Operators can’t see the team schedule', async () => {
    const s = setup();
    await expect(s.schedule.execute(s.operator, { date: MON })).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe('Conflicts', () => {
  it('a stale save is a ConflictError', async () => {
    const s = setup();
    const r = await s.request.execute(s.operator, { dates: [MON] });
    const original = s.daysOff.save.bind(s.daysOff);
    s.daysOff.save = async () => false;
    await expect(s.decide.execute(s.owner, r.id, 'approve')).rejects.toBeInstanceOf(ConflictError);
    s.daysOff.save = original;
  });
});
