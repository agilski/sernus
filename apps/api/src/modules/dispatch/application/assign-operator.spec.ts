import { beforeEach, describe, expect, it } from 'vitest';
import type { ProviderMemberRole } from '@sernus/contracts';
import { FakeDispatchBookings, FakeDispatchSlots, FakeDispatchTeam, InMemoryAssignments } from '../../../../test/fakes/dispatch.fakes.js';
import { FakeUnitOfWork } from '../../../../test/fakes/scheduling.fakes.js';
import { RuleViolationError } from '../../../shared/domain/errors.js';
import {
  AcceptRescheduleWithOperatorUseCase,
  AssignPicUseCase,
  ConfirmWithOperatorUseCase,
  EndAssignmentsUseCase,
  JobTransfersService,
  OperatorCandidatesUseCase,
  ReassignOperatorUseCase,
} from './assign-operator.use-case.js';

const ORG = '0190a000-0000-7000-8000-0000000000aa';
const B1 = '0190a000-0000-7000-8000-0000000000b1';
const B2 = '0190a000-0000-7000-8000-0000000000b2';
const B3 = '0190a000-0000-7000-8000-0000000000b3';
const M1 = '0190a000-0000-7000-8000-0000000000e1';
const M2 = '0190a000-0000-7000-8000-0000000000e2';
const start = new Date('2026-12-20T03:00:00Z');
const end = new Date('2026-12-20T04:00:00Z');
const member = (role: ProviderMemberRole = 'admin') => ({ userId: '0190a000-0000-7000-8000-0000000000f1', orgId: ORG, role });

let assignments: InMemoryAssignments;
let bookings: FakeDispatchBookings;
let slots: FakeDispatchSlots;
let team: FakeDispatchTeam;
let uow: FakeUnitOfWork;
const now = new Date('2026-12-19T03:00:00Z');
const clock = { now: () => now };

type Status = 'pending' | 'booked' | 'on_the_way' | 'on_progress' | 'cancelled' | 'finished' | 'deposit_due' | 'quote_sent';
const addJob = (id: string, status: Status, version = 0, type: 'standard' | 'quote' = 'standard') =>
  bookings.jobs.set(id, { id, orgId: ORG, type, status, version, startsAt: start, endsAt: end, allDay: false, reschedule: null });

const codeOf = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return e instanceof RuleViolationError ? { code: e.code, details: e.details } : (e as Error).constructor.name;
  }
  return 'no error';
};

beforeEach(() => {
  assignments = new InMemoryAssignments();
  bookings = new FakeDispatchBookings();
  slots = new FakeDispatchSlots();
  team = new FakeDispatchTeam();
  uow = new FakeUnitOfWork();
});

const confirm = () => new ConfirmWithOperatorUseCase(bookings, slots, assignments, uow, clock);
const reassign = () => new ReassignOperatorUseCase(bookings, slots, assignments, uow, clock);

describe('Confirm with an operator (Pending → Booked; decided 2026-12-13: no confirm without one)', () => {
  it('confirms, pins the hold and records the assignment in one unit of work', async () => {
    addJob(B1, 'pending');
    expect(await confirm().execute(member(), B1, { version: 0, memberId: M1 })).toEqual({ id: B1, status: 'booked', version: 1, operatorMemberId: M1 });
    expect(slots.pins).toEqual([{ bookingId: B1, memberId: M1 }]);
    expect(assignments.active()).toEqual([{ bookingId: B1, memberId: M1 }]);
    expect(assignments.events).toEqual([{ type: 'OperatorAssigned', payload: expect.objectContaining({ bookingId: B1, memberId: M1, previousMemberId: null, reason: 'confirmed', assignedBy: member().userId }) }]);
    expect(uow.runs).toBe(1);
  });

  it('a member who isn’t free, doesn’t take jobs, or would strand other bookings: the booking stays Pending', async () => {
    addJob(B1, 'pending');
    slots.results.set(M1, { result: 'unavailable', conflicts: ['overlap'] });
    expect(await codeOf(confirm().execute(member(), B1, { version: 0, memberId: M1 }))).toEqual({ code: 'MEMBER_UNAVAILABLE', details: { conflicts: ['overlap'] } });
    slots.results.set(M1, { result: 'not_job_taker' });
    expect(await codeOf(confirm().execute(member(), B1, { version: 0, memberId: M1 }))).toMatchObject({ code: 'NOT_JOB_TAKER' });
    slots.results.set(M1, { result: 'stranded', bookingIds: [B2] });
    expect(await codeOf(confirm().execute(member(), B1, { version: 0, memberId: M1 }))).toEqual({ code: 'BOOKINGS_NEED_MEMBER', details: { bookingIds: [B2] } });
    expect(bookings.jobs.get(B1)?.status).toBe('pending');
    expect(assignments.active()).toEqual([]);
  });

  it('refused booking rules (old version, too late) never pin anyone', async () => {
    addJob(B1, 'pending');
    bookings.confirmRefusal = new RuleViolationError('CONFIRM_TOO_LATE', 'Too late');
    expect(await codeOf(confirm().execute(member(), B1, { version: 0, memberId: M1 }))).toMatchObject({ code: 'CONFIRM_TOO_LATE' });
    expect(slots.pins).toEqual([]);
  });
});

describe('Reassign a Booked job', () => {
  beforeEach(async () => {
    addJob(B1, 'pending');
    await confirm().execute(member(), B1, { version: 0, memberId: M1 });
    assignments.events = [];
  });

  it('moves it to another operator; the booking’s version stays', async () => {
    expect(await reassign().execute(member(), B1, { version: 1, memberId: M2 })).toEqual({ id: B1, status: 'booked', version: 1, operatorMemberId: M2 });
    expect(assignments.active()).toEqual([{ bookingId: B1, memberId: M2 }]);
    expect(assignments.events[0]?.payload).toMatchObject({ memberId: M2, previousMemberId: M1, reason: 'reassigned' });
  });

  it('SAME_OPERATOR, MEMBER_UNAVAILABLE: nothing changes', async () => {
    expect(await codeOf(reassign().execute(member(), B1, { version: 1, memberId: M1 }))).toMatchObject({ code: 'SAME_OPERATOR' });
    slots.results.set(M2, { result: 'unavailable', conflicts: ['on_leave'] });
    expect(await codeOf(reassign().execute(member(), B1, { version: 1, memberId: M2 }))).toMatchObject({ code: 'MEMBER_UNAVAILABLE' });
    expect(assignments.active()).toEqual([{ bookingId: B1, memberId: M1 }]);
  });

  it('JOB_STARTED from On the way on; a Pending or Cancelled booking is INVALID_TRANSITION', async () => {
    for (const status of ['on_the_way', 'on_progress', 'finished'] as const) {
      addJob(B1, status, 1);
      expect(await codeOf(reassign().execute(member(), B1, { version: 1, memberId: M2 }))).toMatchObject({ code: 'JOB_STARTED' });
    }
    addJob(B2, 'pending');
    expect(await codeOf(reassign().execute(member(), B2, { version: 0, memberId: M2 }))).toEqual({ code: 'INVALID_TRANSITION', details: { status: 'pending' } });
    addJob(B3, 'cancelled');
    expect(await codeOf(reassign().execute(member(), B3, { version: 0, memberId: M2 }))).toEqual({ code: 'INVALID_TRANSITION', details: { status: 'cancelled' } });
    expect(slots.pins).toHaveLength(1);
  });

  it('a screen with an older version gets the booking’s 409', async () => {
    expect(await codeOf(reassign().execute(member(), B1, { version: 0, memberId: M2 }))).toBe('ConflictError');
  });
});

describe('Accept a reschedule with an operator free at the new time (RC-03, GAP-07)', () => {
  const later = { startsAt: new Date('2026-12-20T07:00:00Z'), endsAt: new Date('2026-12-20T08:00:00Z'), allDay: false };
  const accept = () => new AcceptRescheduleWithOperatorUseCase(bookings, slots, assignments, uow, clock);
  beforeEach(async () => {
    addJob(B1, 'pending');
    await confirm().execute(member(), B1, { version: 0, memberId: M1 });
    assignments.events = [];
    bookings.requested.set(B1, later);
  });

  it('the same operator: the booking and the hold move; no new assignment', async () => {
    expect(await accept().execute(member(), B1, { version: 1, memberId: M1 })).toMatchObject({ id: B1, version: 2, startsAt: later.startsAt.toISOString() });
    expect(slots.moves).toEqual([{ bookingId: B1, orgId: ORG, time: later, memberId: M1 }]);
    expect(assignments.active()).toEqual([{ bookingId: B1, memberId: M1 }]);
    expect(assignments.events).toEqual([]);
  });

  it('another operator: the job is handed over to them', async () => {
    await accept().execute(member(), B1, { version: 1, memberId: M2 });
    expect(assignments.active()).toEqual([{ bookingId: B1, memberId: M2 }]);
    expect(assignments.events[0]?.payload).toMatchObject({ memberId: M2, previousMemberId: M1, reason: 'rescheduled' });
  });

  it('a member who isn’t free then, doesn’t take jobs or would strand others: refused, nothing recorded', async () => {
    slots.moveResults.set(M2, { result: 'unavailable', conflicts: ['overlap'] });
    expect(await codeOf(accept().execute(member(), B1, { version: 1, memberId: M2 }))).toEqual({ code: 'MEMBER_UNAVAILABLE', details: { conflicts: ['overlap'] } });
    slots.moveResults.set(M2, { result: 'not_job_taker' });
    expect(await codeOf(accept().execute(member(), B1, { version: 1, memberId: M2 }))).toMatchObject({ code: 'NOT_JOB_TAKER' });
    slots.moveResults.set(M2, { result: 'stranded', bookingIds: [B2] });
    expect(await codeOf(accept().execute(member(), B1, { version: 1, memberId: M2 }))).toEqual({ code: 'BOOKINGS_NEED_MEMBER', details: { bookingIds: [B2] } });
    slots.moveResults.set(M2, { result: 'taken' });
    expect(await codeOf(accept().execute(member(), B1, { version: 1, memberId: M2 }))).toMatchObject({ code: 'MEMBER_UNAVAILABLE' });
    slots.moveResults.set(M2, { result: 'not_offered' });
    expect(await codeOf(accept().execute(member(), B1, { version: 1, memberId: M2 }))).toMatchObject({ code: 'SLOT_NOT_OFFERED' });
    expect(assignments.active()).toEqual([{ bookingId: B1, memberId: M1 }]);
    expect(assignments.events).toEqual([]);
  });
});

describe('The operator picker', () => {
  it('everyone who takes jobs with name, role, why not, and who has it now; the job’s own time never counts against them', async () => {
    addJob(B1, 'pending');
    await confirm().execute(member(), B1, { version: 0, memberId: M1 });
    team.people = [
      { memberId: M1, name: 'Budi', role: 'operator' },
      { memberId: M2, name: 'Sari', role: 'owner' },
    ];
    slots.list = [
      { memberId: M1, available: true, conflicts: [], otherJobsThatDay: 0 },
      { memberId: M2, available: false, conflicts: ['overlap'], otherJobsThatDay: 2 },
    ];
    const rows = await new OperatorCandidatesUseCase(bookings, slots, assignments, team).execute(member(), B1);
    expect(rows).toEqual([
      { memberId: M1, name: 'Budi', role: 'operator', current: true, available: true, conflicts: [], otherJobsThatDay: 0 },
      { memberId: M2, name: 'Sari', role: 'owner', current: false, available: false, conflicts: ['overlap'], otherJobsThatDay: 2 },
    ]);
    expect(slots.asked).toEqual([{ orgId: ORG, start, end, allDay: false, jobId: B1 }]);
  });

  it('for a waiting reschedule request: who is free at the time it asks for; none waiting is NO_RESCHEDULE_REQUEST', async () => {
    addJob(B1, 'booked', 1);
    const picker = new OperatorCandidatesUseCase(bookings, slots, assignments, team);
    expect(await codeOf(picker.execute(member(), B1, { for: 'reschedule' }))).toMatchObject({ code: 'NO_RESCHEDULE_REQUEST' });
    const later = { startsAt: new Date('2026-12-20T07:00:00Z'), endsAt: new Date('2026-12-20T08:00:00Z'), allDay: false };
    bookings.jobs.set(B1, { ...bookings.jobs.get(B1)!, reschedule: later });
    await picker.execute(member(), B1, { for: 'reschedule' });
    expect(slots.asked).toEqual([{ orgId: ORG, start: later.startsAt, end: later.endsAt, allDay: false, jobId: B1 }]);
  });
});

describe('A removed member’s jobs (JOB_TRANSFERS for providers)', () => {
  const transfers = () => new JobTransfersService(bookings, slots, assignments, clock);

  beforeEach(async () => {
    for (const id of [B1, B2, B3]) {
      addJob(id, 'pending');
      await confirm().execute(member(), id, { version: 0, memberId: M1 });
    }
    addJob(B3, 'on_the_way', 2);
  });

  it('splits them into started (blocks removal) and upcoming (needs a replacement)', async () => {
    expect(await transfers().jobsOf(ORG, M1)).toEqual({ upcoming: [B1, B2], started: [B3] });
    expect(await transfers().jobsOf(ORG, M2)).toEqual({ upcoming: [], started: [] });
  });

  it('moves every upcoming job to the replacement', async () => {
    expect(await transfers().transfer({ orgId: ORG, fromMemberId: M1, toMemberId: M2, by: member().userId })).toEqual([B1, B2]);
    expect(assignments.active()).toEqual(expect.arrayContaining([{ bookingId: B1, memberId: M2 }, { bookingId: B2, memberId: M2 }, { bookingId: B3, memberId: M1 }]));
    expect(assignments.events.at(-1)?.payload).toMatchObject({ reason: 'member_removed', previousMemberId: M1 });
  });

  it('REPLACEMENT_UNAVAILABLE names every job they can’t take (themselves included)', async () => {
    expect(await codeOf(transfers().transfer({ orgId: ORG, fromMemberId: M1, toMemberId: M1, by: member().userId }))).toEqual({ code: 'REPLACEMENT_UNAVAILABLE', details: { bookingIds: [B1, B2] } });
    slots.results.set(`${B2}:${M2}`, { result: 'unavailable', conflicts: ['overlap'] });
    expect(await codeOf(transfers().transfer({ orgId: ORG, fromMemberId: M1, toMemberId: M2, by: member().userId }))).toEqual({ code: 'REPLACEMENT_UNAVAILABLE', details: { bookingIds: [B2] } });
  });
});

describe('A job ends with its booking', () => {
  it('cancelled, completed or expired end the active assignment; other changes don’t', async () => {
    addJob(B1, 'pending');
    await confirm().execute(member(), B1, { version: 0, memberId: M1 });
    const endJobs = new EndAssignmentsUseCase(assignments);
    await endJobs.execute({ bookingId: B1, to: 'on_the_way' }, now);
    expect(assignments.active()).toHaveLength(1);
    await endJobs.execute({ bookingId: B1, to: 'cancelled' }, now);
    expect(assignments.active()).toEqual([]);
    expect([...assignments.rows.values()][0]?.snapshot().endReason).toBe('booking_ended');
  });
});

describe('A quote job’s person in charge (roadmap 12.4)', () => {
  const assignPic = () => new AssignPicUseCase(bookings, slots, assignments, uow, clock);

  it('Owner or Admin assigns a PIC to a Booked quote job: every day still to come is pinned, PicAssigned, the version stays', async () => {
    addJob(B1, 'booked', 3, 'quote');
    expect(await assignPic().execute(member(), B1, { version: 3, memberId: M1 })).toEqual({ id: B1, status: 'booked', version: 3, operatorMemberId: M1 });
    expect(slots.dayPins).toEqual([{ bookingId: B1, memberId: M1 }]);
    expect(assignments.active()).toEqual([{ bookingId: B1, memberId: M1 }]);
    expect([...assignments.rows.values()][0]!.snapshot().kind).toBe('pic');
    expect(assignments.events).toEqual([{ type: 'PicAssigned', payload: expect.objectContaining({ memberId: M1, previousMemberId: null, reason: 'assigned' }) }]);
    expect(uow.runs).toBe(1);
  });

  it('changes the PIC any time before Finished, mid-job included (GAP-18); the same member is SAME_PIC', async () => {
    addJob(B1, 'booked', 3, 'quote');
    await assignPic().execute(member('owner'), B1, { version: 3, memberId: M1 });
    addJob(B1, 'on_progress', 4, 'quote');
    await assignPic().execute(member(), B1, { version: 4, memberId: M2 });
    expect(assignments.active()).toEqual([{ bookingId: B1, memberId: M2 }]);
    expect(assignments.events.at(-1)).toEqual({ type: 'PicAssigned', payload: expect.objectContaining({ memberId: M2, previousMemberId: M1, reason: 'changed' }) });
    expect(await codeOf(assignPic().execute(member(), B1, { version: 4, memberId: M2 }))).toMatchObject({ code: 'SAME_PIC' });
  });

  it('before Booked, from Finished on, or on a standard booking: refused, nothing pinned', async () => {
    for (const status of ['quote_sent', 'deposit_due', 'finished', 'cancelled'] as const) {
      addJob(B1, status, 1, 'quote');
      expect(await codeOf(assignPic().execute(member(), B1, { version: 1, memberId: M1 }))).toEqual({ code: 'INVALID_TRANSITION', details: { status } });
    }
    addJob(B2, 'booked', 1);
    expect(await codeOf(assignPic().execute(member(), B2, { version: 1, memberId: M1 }))).toMatchObject({ code: 'NOT_QUOTE_JOB' });
    expect(slots.dayPins).toEqual([]);
  });

  it('a member with a clash on any day still to come: MEMBER_UNAVAILABLE naming the days; not a job taker, or stranding others: refused', async () => {
    addJob(B1, 'booked', 1, 'quote');
    slots.dayResults.set(M1, { result: 'unavailable', conflicts: ['on_leave'], dates: ['2026-12-21'] });
    expect(await codeOf(assignPic().execute(member(), B1, { version: 1, memberId: M1 }))).toEqual({ code: 'MEMBER_UNAVAILABLE', details: { conflicts: ['on_leave'], dates: ['2026-12-21'] } });
    slots.dayResults.set(M1, { result: 'not_job_taker' });
    expect(await codeOf(assignPic().execute(member(), B1, { version: 1, memberId: M1 }))).toMatchObject({ code: 'NOT_JOB_TAKER' });
    slots.dayResults.set(M1, { result: 'stranded', bookingIds: [B2] });
    expect(await codeOf(assignPic().execute(member(), B1, { version: 1, memberId: M1 }))).toEqual({ code: 'BOOKINGS_NEED_MEMBER', details: { bookingIds: [B2] } });
    expect(assignments.active()).toEqual([]);
  });

  it('a stale screen gets the booking’s 409', async () => {
    addJob(B1, 'booked', 2, 'quote');
    expect(await codeOf(assignPic().execute(member(), B1, { version: 1, memberId: M1 }))).toBe('ConflictError');
  });

  it('a quote job can’t be reassigned through the operator route (PIC_JOB)', async () => {
    addJob(B1, 'booked', 1, 'quote');
    expect(await codeOf(reassign().execute(member(), B1, { version: 1, memberId: M1 }))).toMatchObject({ code: 'PIC_JOB' });
  });

  it('the picker for a quote job checks every day still to come and names the days that clash', async () => {
    addJob(B1, 'booked', 1, 'quote');
    await assignPic().execute(member(), B1, { version: 1, memberId: M1 });
    team.people = [
      { memberId: M1, name: 'Budi', role: 'operator' },
      { memberId: M2, name: 'Sari', role: 'admin' },
    ];
    slots.dayList = [
      { memberId: M1, available: true, conflicts: [], conflictDates: [], otherJobsThatDay: 0 },
      { memberId: M2, available: false, conflicts: ['overlap'], conflictDates: ['2026-12-21'], otherJobsThatDay: 1 },
    ];
    expect(await new OperatorCandidatesUseCase(bookings, slots, assignments, team).execute(member(), B1)).toEqual([
      { memberId: M1, name: 'Budi', role: 'operator', current: true, available: true, conflicts: [], conflictDates: [], otherJobsThatDay: 0 },
      { memberId: M2, name: 'Sari', role: 'admin', current: false, available: false, conflicts: ['overlap'], conflictDates: ['2026-12-21'], otherJobsThatDay: 1 },
    ]);
    expect(slots.asked).toEqual([]);
  });

  it('a removed member’s upcoming quote jobs move to the replacement as PIC; started ones block the removal', async () => {
    addJob(B1, 'booked', 1, 'quote');
    addJob(B2, 'booked', 1, 'quote');
    await assignPic().execute(member(), B1, { version: 1, memberId: M1 });
    await assignPic().execute(member(), B2, { version: 1, memberId: M1 });
    addJob(B2, 'on_progress', 2, 'quote');
    const transfers = new JobTransfersService(bookings, slots, assignments, clock);
    expect(await transfers.jobsOf(ORG, M1)).toEqual({ upcoming: [B1], started: [B2] });
    expect(await transfers.transfer({ orgId: ORG, fromMemberId: M1, toMemberId: M2, by: member().userId })).toEqual([B1]);
    expect(slots.dayPins.at(-1)).toEqual({ bookingId: B1, memberId: M2 });
    expect(assignments.events.at(-1)).toEqual({ type: 'PicAssigned', payload: expect.objectContaining({ memberId: M2, previousMemberId: M1, reason: 'member_removed' }) });
  });
});
