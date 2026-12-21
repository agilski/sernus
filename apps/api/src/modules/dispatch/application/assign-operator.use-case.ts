import { Inject, Injectable } from '@nestjs/common';
import type {
  AcceptRescheduleRequest,
  AssignOperatorRequest,
  AssignPicRequest,
  BookingChange,
  BookingStatus,
  ConfirmBookingRequest,
  OperatorCandidate,
  OperatorCandidatesQuery,
  RescheduleResult,
} from '@sernus/contracts';
import type { JobTransfers } from '../../../shared/application/access/job-transfers.port.js';
import type { MemberContext } from '../../../shared/application/access/provider-policy.js';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { UNIT_OF_WORK, type UnitOfWork } from '../../../shared/application/unit-of-work.js';
import { RuleViolationError } from '../../../shared/domain/errors.js';
import { newId } from '../../../shared/domain/id.js';
import { Assignment, type AssignReason } from '../domain/assignment.js';
import {
  ASSIGNMENT_REPOSITORY,
  DISPATCH_BOOKINGS,
  DISPATCH_SLOTS,
  DISPATCH_TEAM,
  type AssignmentRepository,
  type DispatchBookings,
  type DispatchSlots,
  type DispatchTeam,
  type MoveResult,
  type PinDaysResult,
  type PinResult,
} from './ports/dispatch.ports.js';

/** The job is under way or done: it stays with whoever started it. */
const STARTED: ReadonlySet<BookingStatus> = new Set(['on_the_way', 'on_progress', 'finished', 'completed']);
/** The booking is over: its assignment ends with it. */
const ENDED: ReadonlySet<BookingStatus> = new Set(['cancelled', 'completed', 'expired']);

/** Turns a refused pin into the error the screen shows; nothing was changed. */
const assertPinned = (pin: PinResult): void => {
  switch (pin.result) {
    case 'assigned':
      return;
    case 'unavailable':
      throw new RuleViolationError('MEMBER_UNAVAILABLE', 'This member can’t take the job then', { conflicts: pin.conflicts });
    case 'not_job_taker':
      throw new RuleViolationError('NOT_JOB_TAKER', 'This member doesn’t take jobs in this team');
    case 'stranded':
      throw new RuleViolationError('BOOKINGS_NEED_MEMBER', 'Other bookings waiting for this member would have nobody to take them', { bookingIds: pin.bookingIds });
    case 'no_hold':
      throw new Error('The booking holds no slot to assign');
  }
};

/** A quote job's PIC (12.4): the refused pin as the screen shows it; nothing was changed. */
const assertPinnedDays = (pin: PinDaysResult): void => {
  if (pin.result === 'unavailable') throw new RuleViolationError('MEMBER_UNAVAILABLE', 'This member can’t take every day of the job', { conflicts: pin.conflicts, dates: pin.dates });
  assertPinned(pin);
};

/** A quote job's PIC is assigned from Booked until it's Finished (12.4). */
const PIC_OPEN: ReadonlySet<BookingStatus> = new Set(['booked', 'on_progress']);

/** Pins a quote job's days still to come to the member, then records them as its PIC. */
const pinDaysAndRecord = async (
  slots: DispatchSlots,
  assignments: AssignmentRepository,
  input: { orgId: string; bookingId: string; memberId: string; by: string; reason?: AssignReason; now: Date },
): Promise<void> => {
  assertPinnedDays(await slots.assignDays(input.bookingId, input.memberId));
  const current = await assignments.activeFor(input.bookingId, 'pic');
  const reason = input.reason ?? (current ? 'changed' : 'assigned');
  const { assignment, ended } = Assignment.handOver(current, { id: newId(), ...input, reason, kind: 'pic' });
  await assignments.save(assignment, ended);
};

const unavailableThen = (conflicts: unknown) => new RuleViolationError('MEMBER_UNAVAILABLE', 'This member can’t take the job then', { conflicts });

/** Turns a refused move to the new time into the error the screen shows; nothing was changed. */
const assertMoved = (move: MoveResult): void => {
  switch (move.result) {
    case 'moved':
      return;
    case 'unavailable':
      throw unavailableThen(move.conflicts);
    case 'taken':
      throw unavailableThen([]);
    case 'not_job_taker':
      throw new RuleViolationError('NOT_JOB_TAKER', 'This member doesn’t take jobs in this team');
    case 'stranded':
      throw new RuleViolationError('BOOKINGS_NEED_MEMBER', 'Other bookings waiting for this member would have nobody to take them', { bookingIds: move.bookingIds });
    case 'not_offered':
      throw new RuleViolationError('SLOT_NOT_OFFERED', 'This time can’t be booked');
    case 'no_hold':
      throw new Error('The booking holds no slot to move');
  }
};

/**
 * Pins the hold to the member, then records the assignment. The current assignment is read after
 * the pin, which takes the business's lock, so two reassigns can't both replace the same one.
 */
const pinAndRecord = async (
  slots: DispatchSlots,
  assignments: AssignmentRepository,
  input: { orgId: string; bookingId: string; memberId: string; by: string; reason: AssignReason; now: Date },
): Promise<void> => {
  assertPinned(await slots.assign(input.bookingId, input.memberId));
  const current = await assignments.activeFor(input.bookingId);
  const { assignment, ended } = Assignment.handOver(current, { id: newId(), ...input });
  await assignments.save(assignment, ended);
};

/**
 * Owner or Admin: Pending → Booked with the operator who will do it (decided 2026-12-13: no
 * confirm without an operator free then). The confirm, the pinned hold and the assignment
 * commit together; any refusal leaves the booking Pending.
 */
@Injectable()
export class ConfirmWithOperatorUseCase {
  constructor(
    @Inject(DISPATCH_BOOKINGS) private readonly bookings: DispatchBookings,
    @Inject(DISPATCH_SLOTS) private readonly slots: DispatchSlots,
    @Inject(ASSIGNMENT_REPOSITORY) private readonly assignments: AssignmentRepository,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  execute(member: MemberContext, bookingId: string, body: ConfirmBookingRequest): Promise<BookingChange> {
    return this.uow.run(async () => {
      const pin = () => pinAndRecord(this.slots, this.assignments, { orgId: member.orgId, bookingId, memberId: body.memberId, by: member.userId, reason: 'confirmed', now: this.clock.now() });
      const booking = await this.bookings.confirm(member, bookingId, body.version, pin);
      return { ...booking, operatorMemberId: body.memberId };
    });
  }
}

/**
 * Owner or Admin: a Booked job to another member free then. JOB_STARTED from On the way on.
 * The booking itself doesn't change (same version); the version only catches a stale screen.
 */
@Injectable()
export class ReassignOperatorUseCase {
  constructor(
    @Inject(DISPATCH_BOOKINGS) private readonly bookings: DispatchBookings,
    @Inject(DISPATCH_SLOTS) private readonly slots: DispatchSlots,
    @Inject(ASSIGNMENT_REPOSITORY) private readonly assignments: AssignmentRepository,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  execute(member: MemberContext, bookingId: string, body: AssignOperatorRequest): Promise<BookingChange> {
    return this.uow.run(async () => {
      const job = await this.bookings.job(bookingId, member.orgId, body.version);
      if (job.type === 'quote') throw new RuleViolationError('PIC_JOB', 'A quote job has a person in charge: assign the PIC instead');
      if (STARTED.has(job.status)) throw new RuleViolationError('JOB_STARTED', 'The job has started; it stays with whoever started it');
      if (job.status !== 'booked') throw new RuleViolationError('INVALID_TRANSITION', 'Only a Booked job can be reassigned', { status: job.status });
      await pinAndRecord(this.slots, this.assignments, { orgId: member.orgId, bookingId, memberId: body.memberId, by: member.userId, reason: 'reassigned', now: this.clock.now() });
      return { id: job.id, status: job.status, version: job.version, operatorMemberId: body.memberId };
    });
  }
}

/**
 * Owner or Admin: assigns or changes a quote job's person in charge (12.4): from Booked until it's
 * Finished, mid-job included (GAP-18), to anyone who takes jobs and is free on every day still to
 * come. The days' holds and the assignment commit together; the booking itself doesn't change.
 */
@Injectable()
export class AssignPicUseCase {
  constructor(
    @Inject(DISPATCH_BOOKINGS) private readonly bookings: DispatchBookings,
    @Inject(DISPATCH_SLOTS) private readonly slots: DispatchSlots,
    @Inject(ASSIGNMENT_REPOSITORY) private readonly assignments: AssignmentRepository,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  execute(member: MemberContext, bookingId: string, body: AssignPicRequest): Promise<BookingChange> {
    return this.uow.run(async () => {
      const job = await this.bookings.job(bookingId, member.orgId, body.version);
      if (job.type !== 'quote') throw new RuleViolationError('NOT_QUOTE_JOB', 'Only a quote job has a person in charge');
      if (!PIC_OPEN.has(job.status)) throw new RuleViolationError('INVALID_TRANSITION', 'A person in charge is assigned from Booked until the job is finished', { status: job.status });
      await pinDaysAndRecord(this.slots, this.assignments, { orgId: member.orgId, bookingId, memberId: body.memberId, by: member.userId, now: this.clock.now() });
      return { id: job.id, status: job.status, version: job.version, operatorMemberId: body.memberId };
    });
  }
}

/**
 * Owner or Admin: accepts a Booked booking's reschedule request with the operator who will do it
 * at the new time (GAP-07: nobody free means only Decline). The booking's new time, the hold moved
 * to that member and a hand-over (when it's someone else) commit together; any refusal leaves the
 * request waiting and the booking at its time.
 */
@Injectable()
export class AcceptRescheduleWithOperatorUseCase {
  constructor(
    @Inject(DISPATCH_BOOKINGS) private readonly bookings: DispatchBookings,
    @Inject(DISPATCH_SLOTS) private readonly slots: DispatchSlots,
    @Inject(ASSIGNMENT_REPOSITORY) private readonly assignments: AssignmentRepository,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  execute(member: MemberContext, bookingId: string, body: AcceptRescheduleRequest): Promise<RescheduleResult> {
    return this.uow.run(() =>
      this.bookings.acceptReschedule(member, bookingId, body.version, async (orgId, time) => {
        assertMoved(await this.slots.move(bookingId, orgId, time, body.memberId));
        const current = await this.assignments.activeFor(bookingId);
        if (current?.snapshot().memberId === body.memberId) return;
        const { assignment, ended } = Assignment.handOver(current, { id: newId(), orgId, bookingId, memberId: body.memberId, by: member.userId, reason: 'rescheduled', now: this.clock.now() });
        await this.assignments.save(assignment, ended);
      }),
    );
  }
}

/** The assign picker (P01, for confirm, reassign and accepting a reschedule): everyone who takes jobs, free or why not. */
@Injectable()
export class OperatorCandidatesUseCase {
  constructor(
    @Inject(DISPATCH_BOOKINGS) private readonly bookings: DispatchBookings,
    @Inject(DISPATCH_SLOTS) private readonly slots: DispatchSlots,
    @Inject(ASSIGNMENT_REPOSITORY) private readonly assignments: AssignmentRepository,
    @Inject(DISPATCH_TEAM) private readonly team: DispatchTeam,
  ) {}

  async execute(member: MemberContext, bookingId: string, query: OperatorCandidatesQuery = { for: 'booking' }): Promise<OperatorCandidate[]> {
    const job = await this.bookings.job(bookingId, member.orgId);
    const time = query.for === 'reschedule' ? job.reschedule : job;
    if (!time) throw new RuleViolationError('NO_RESCHEDULE_REQUEST', 'No reschedule request waits for an answer');
    const quote = job.type === 'quote';
    const [candidates, current, people] = await Promise.all([
      quote ? this.slots.dayCandidates(member.orgId, job.id) : this.slots.candidates(member.orgId, { start: time.startsAt, end: time.endsAt, allDay: time.allDay, jobId: job.id }),
      this.assignments.activeFor(bookingId, quote ? 'pic' : 'operator'),
      this.team.members(member.orgId),
    ]);
    const byId = new Map(people.map((p) => [p.memberId, p]));
    const holder = current?.snapshot().memberId ?? null;
    return (candidates ?? []).flatMap((c) => {
      const person = byId.get(c.memberId);
      if (!person) return [];
      const dates = 'conflictDates' in c ? { conflictDates: c.conflictDates as string[] } : {};
      return [{ memberId: c.memberId, name: person.name, role: person.role, current: c.memberId === holder, available: c.available, conflicts: c.conflicts, ...dates, otherJobsThatDay: c.otherJobsThatDay }];
    });
  }
}

/** JOB_TRANSFERS (registered for providers): a member's jobs, and moving them when they leave. */
@Injectable()
export class JobTransfersService implements JobTransfers {
  constructor(
    @Inject(DISPATCH_BOOKINGS) private readonly bookings: DispatchBookings,
    @Inject(DISPATCH_SLOTS) private readonly slots: DispatchSlots,
    @Inject(ASSIGNMENT_REPOSITORY) private readonly assignments: AssignmentRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async jobsOf(orgId: string, memberId: string) {
    const bookingIds = await this.assignments.activeOf(orgId, memberId);
    const statuses = await this.bookings.statuses(bookingIds);
    const of = (wanted: (s: BookingStatus) => boolean) => bookingIds.filter((id) => wanted(statuses.get(id)!)).sort();
    return { upcoming: of((s) => s === 'booked'), started: of((s) => s === 'on_the_way' || s === 'on_progress') };
  }

  /** Inside the caller's unit of work (the removal): all move, or REPLACEMENT_UNAVAILABLE and none. */
  async transfer({ orgId, fromMemberId, toMemberId, by }: { orgId: string; fromMemberId: string; toMemberId: string; by: string }) {
    const { upcoming } = await this.jobsOf(orgId, fromMemberId);
    if (toMemberId === fromMemberId) throw unavailable(upcoming);
    const refused: string[] = [];
    const now = this.clock.now();
    for (const bookingId of upcoming) {
      // A quote job moves as its PIC, every day still to come (12.4).
      const kind = (await this.bookings.job(bookingId, orgId)).type === 'quote' ? 'pic' : 'operator';
      const pin = kind === 'pic' ? await this.slots.assignDays(bookingId, toMemberId) : await this.slots.assign(bookingId, toMemberId);
      if (pin.result !== 'assigned') {
        refused.push(bookingId);
        continue;
      }
      const current = await this.assignments.activeFor(bookingId, kind);
      const { assignment, ended } = Assignment.handOver(current, { id: newId(), orgId, bookingId, memberId: toMemberId, by, reason: 'member_removed', now, kind });
      await this.assignments.save(assignment, ended);
    }
    if (refused.length > 0) throw unavailable(refused);
    return upcoming;
  }
}

const unavailable = (bookingIds: string[]) => new RuleViolationError('REPLACEMENT_UNAVAILABLE', 'The replacement can’t take every one of these jobs', { bookingIds });

/** On a booking's status change: a cancelled, completed or expired booking's assignment ends. */
@Injectable()
export class EndAssignmentsUseCase {
  constructor(@Inject(ASSIGNMENT_REPOSITORY) private readonly assignments: AssignmentRepository) {}

  async execute(change: { bookingId: string; to: BookingStatus }, at: Date): Promise<void> {
    if (ENDED.has(change.to)) await this.assignments.endActive(change.bookingId, 'booking_ended', at);
  }
}
