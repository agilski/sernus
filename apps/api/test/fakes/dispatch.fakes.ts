import type { BookingStatus, JobCandidate } from '@sernus/contracts';
import type { MemberContext } from '../../src/shared/application/access/provider-policy.js';
import { NotFoundError, ConflictError } from '../../src/shared/domain/errors.js';
import type {
  AssignmentRepository,
  DispatchBookings,
  DispatchJob,
  DispatchSlots,
  DispatchTeam,
  MoveResult,
  PinDaysResult,
  PinResult,
} from '../../src/modules/dispatch/application/ports/dispatch.ports.js';
import { Assignment, type AssignmentEndReason } from '../../src/modules/dispatch/domain/assignment.js';

/** Assignments in memory; `saved` records every save in order. */
export class InMemoryAssignments implements AssignmentRepository {
  rows = new Map<string, Assignment>();
  events: { type: string; payload: unknown }[] = [];

  async activeFor(bookingId: string) {
    const row = [...this.rows.values()].find((a) => a.snapshot().bookingId === bookingId && !a.snapshot().endedAt);
    return row ? Assignment.restore(row.snapshot()) : null;
  }

  async save(assignment: Assignment, ended: Assignment | null) {
    if (ended) this.rows.set(ended.snapshot().id, Assignment.restore(ended.snapshot()));
    this.rows.set(assignment.snapshot().id, Assignment.restore(assignment.snapshot()));
    this.events.push(...assignment.pullEvents().map((e) => ({ type: e.type, payload: e.payload })));
  }

  async activeOf(orgId: string, memberId: string) {
    return [...this.rows.values()].filter((a) => a.snapshot().orgId === orgId && a.snapshot().memberId === memberId && !a.snapshot().endedAt).map((a) => a.snapshot().bookingId);
  }

  async endActive(bookingId: string, reason: AssignmentEndReason, now: Date) {
    const row = [...this.rows.values()].find((a) => a.snapshot().bookingId === bookingId && !a.snapshot().endedAt);
    return row ? row.end(reason, now) : false;
  }

  async operatorsOf(bookingIds: readonly string[]) {
    const rows = [...this.rows.values()].map((a) => a.snapshot()).filter((a) => bookingIds.includes(a.bookingId) && (!a.endedAt || a.endReason === 'booking_ended'));
    return new Map(rows.sort((a, b) => a.assignedAt.getTime() - b.assignedAt.getTime()).map((a) => [a.bookingId, a.memberId] as const));
  }

  async jobsOf(orgId: string, memberId: string, since: Date) {
    const rows = [...this.rows.values()].map((a) => a.snapshot());
    return [...new Set(rows.filter((a) => a.orgId === orgId && a.memberId === memberId && (!a.endedAt || (a.endReason === 'booking_ended' && a.endedAt >= since))).map((a) => a.bookingId))];
  }

  active() {
    return [...this.rows.values()].filter((a) => !a.snapshot().endedAt).map((a) => ({ bookingId: a.snapshot().bookingId, memberId: a.snapshot().memberId }));
  }
}

/** Bookings for dispatch: confirm runs the pin step, then marks the booking Booked. */
export class FakeDispatchBookings implements DispatchBookings {
  jobs = new Map<string, DispatchJob>();
  confirmRefusal: Error | null = null;

  async job(bookingId: string, orgId: string, seenVersion?: number) {
    const job = this.jobs.get(bookingId);
    if (!job || job.orgId !== orgId) throw new NotFoundError('No such booking');
    if (seenVersion !== undefined && seenVersion !== job.version) throw new ConflictError('This booking was just updated');
    return { ...job };
  }

  async statuses(bookingIds: readonly string[]) {
    return new Map(bookingIds.flatMap((id) => (this.jobs.has(id) ? [[id, this.jobs.get(id)!.status] as [string, BookingStatus]] : [])));
  }

  /** The time each booking's waiting reschedule request asks for. */
  requested = new Map<string, { startsAt: Date; endsAt: Date; allDay: boolean }>();

  async acceptReschedule(member: MemberContext, bookingId: string, version: number, pin: (orgId: string, time: { startsAt: Date; endsAt: Date; allDay: boolean }) => Promise<void>) {
    const job = await this.job(bookingId, member.orgId, version);
    const time = this.requested.get(bookingId);
    if (!time) throw new Error('No request');
    await pin(job.orgId, time);
    this.jobs.set(bookingId, { ...job, ...time, version: job.version + 1 });
    return { id: bookingId, status: job.status, version: job.version + 1, startsAt: time.startsAt.toISOString(), endsAt: time.endsAt.toISOString(), allDay: time.allDay, reschedule: null };
  }

  async confirm(member: MemberContext, bookingId: string, version: number, pin: () => Promise<void>) {
    const job = await this.job(bookingId, member.orgId, version);
    if (this.confirmRefusal) throw this.confirmRefusal;
    await pin();
    this.jobs.set(bookingId, { ...job, status: 'booked', version: job.version + 1 });
    return { id: bookingId, status: 'booked' as const, version: job.version + 1 };
  }
}

/** Slot pinning with a result per member (default: assigned); records the pins that went through. */
export class FakeDispatchSlots implements DispatchSlots {
  results = new Map<string, PinResult>();
  pins: { bookingId: string; memberId: string }[] = [];
  holders = new Map<string, string>();
  list: JobCandidate[] = [];
  asked: unknown[] = [];

  async assign(bookingId: string, memberId: string): Promise<PinResult> {
    const result = this.results.get(`${bookingId}:${memberId}`) ?? this.results.get(memberId) ?? { result: 'assigned', previousMemberId: this.holders.get(bookingId) ?? null };
    if (result.result === 'assigned') {
      this.pins.push({ bookingId, memberId });
      this.holders.set(bookingId, memberId);
    }
    return result;
  }

  moveResults = new Map<string, MoveResult>();
  moves: { bookingId: string; orgId: string; time: { startsAt: Date; endsAt: Date; allDay: boolean }; memberId: string }[] = [];

  async move(bookingId: string, orgId: string, time: { startsAt: Date; endsAt: Date; allDay: boolean }, memberId: string): Promise<MoveResult> {
    const result = this.moveResults.get(memberId) ?? { result: 'moved' };
    if (result.result === 'moved') {
      this.moves.push({ bookingId, orgId, time, memberId });
      this.holders.set(bookingId, memberId);
    }
    return result;
  }

  async candidates(orgId: string, job: { start: Date; end: Date; allDay: boolean; jobId: string }) {
    this.asked.push({ orgId, ...job });
    return this.list;
  }

  /** A quote job's days (12.4): a result per member (default: assigned). */
  dayResults = new Map<string, PinDaysResult>();
  dayPins: { bookingId: string; memberId: string }[] = [];
  dayList: (JobCandidate & { conflictDates: string[] })[] = [];

  async assignDays(bookingId: string, memberId: string): Promise<PinDaysResult> {
    const result = this.dayResults.get(memberId) ?? { result: 'assigned', previousMemberId: this.holders.get(bookingId) ?? null };
    if (result.result === 'assigned') {
      this.dayPins.push({ bookingId, memberId });
      this.holders.set(bookingId, memberId);
    }
    return result;
  }

  async dayCandidates() {
    return this.dayList;
  }
}

export class FakeDispatchTeam implements DispatchTeam {
  people: { memberId: string; name: string | null; role: 'owner' | 'admin' | 'operator' }[] = [];
  async members() {
    return this.people;
  }
}
