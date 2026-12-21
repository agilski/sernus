import { Inject, Injectable } from '@nestjs/common';
import { MAX_SLOT_HOURS, type MemberConflict, type SlotReleaseReason } from '@sernus/contracts';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { UNIT_OF_WORK, type UnitOfWork } from '../../../shared/application/unit-of-work.js';
import { newId } from '../../../shared/domain/id.js';
import { addDays, localDate, utcAt } from '../../../shared/domain/zoned-time.js';
import { checkSlot } from '../domain/availability.js';
import { canCover, conflictsOf, strandedHolds } from '../domain/member-availability.js';
import { SlotHold } from '../domain/slot-hold.js';
import { ScheduleSources } from './ports/schedule-source.js';
import { busyTimes } from './busy-times.js';
import { SLOT_HOLD_REPOSITORY, type SlotHoldRepository } from './ports/slot-hold.repository.js';
import { TEAM_COMMITMENTS, type TeamCommitments } from './ports/team-commitments.port.js';

/** A standard booking's time: a start and its hours (quantity × the service's hours), or a full day. */
export type HoldRequest =
  | { bookingId: string; orgId: string; start: Date; hours: number }
  | { bookingId: string; orgId: string; date: string; allDay: true };

export type HoldResult = 'held' | 'taken' | 'not_offered';

/** A booking's new time (a reschedule): a start and its hours, or a full day. */
export type HoldTime = { start: Date; hours: number } | { date: string; allDay: true };

/** A quote's days (12.3): held one hold per day, or the days nobody is free; nothing held unless 'held'. */
export type HoldDaysResult = { result: 'held' } | { result: 'taken'; dates: string[] } | { result: 'not_offered' };

export type CheckResult = 'free' | 'taken' | 'not_offered' | 'no_hold';

/** Moving a held booking to a new time (6.6); nothing changes unless 'moved'. */
export type MoveResult =
  | { result: 'moved' | 'taken' | 'not_offered' | 'no_hold' }
  | { result: 'unavailable'; conflicts: MemberConflict[] }
  | { result: 'not_job_taker' }
  | { result: 'stranded'; bookingIds: string[] };

/** Assigning a held booking to a member: who had it, or why not (nothing changes then). */
export type AssignResult =
  | { result: 'assigned'; previousMemberId: string | null }
  | { result: 'unavailable'; conflicts: MemberConflict[] }
  | { result: 'not_job_taker' }
  | { result: 'stranded'; bookingIds: string[] }
  | { result: 'no_hold' };

/** Pinning a quote job's days still to come to its person in charge (12.4); nothing changes unless 'assigned'. */
export type AssignDaysResult =
  | { result: 'assigned'; previousMemberId: string | null }
  | { result: 'unavailable'; conflicts: MemberConflict[]; dates: string[] }
  | { result: 'not_job_taker' }
  | { result: 'stranded'; bookingIds: string[] }
  | { result: 'no_hold' };

const DAY_MS = 86_400_000;

/**
 * Slot holds (exported by SchedulingModule; booking calls it from 6.2). `hold` re-checks the time
 * and takes it in one go under the business's lock, inside the caller's unit of work, so a booking
 * and its hold commit together and two customers can't both take the last free person: 'taken'
 * is "This time was just taken". `release` reopens it on decline, cancel or auto-cancel.
 */
@Injectable()
export class SlotHolds {
  constructor(
    private readonly sources: ScheduleSources,
    @Inject(TEAM_COMMITMENTS) private readonly commitments: TeamCommitments,
    @Inject(SLOT_HOLD_REPOSITORY) private readonly holds: SlotHoldRepository,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async hold(request: HoldRequest): Promise<HoldResult> {
    const { bookingId, orgId } = request;
    const allDay = 'allDay' in request;
    if (!allDay && !(Number.isInteger(request.hours) && request.hours >= 1 && request.hours <= MAX_SLOT_HOURS)) return 'not_offered';
    const [schedule] = await this.sources.schedulesOf([orgId]);
    if (!schedule) return 'not_offered';
    const { timeZone } = schedule;
    const start = allDay ? utcAt(request.date, 0, timeZone) : request.start;
    const end = allDay ? utcAt(addDays(request.date, 1), 0, timeZone) : new Date(request.start.getTime() + request.hours * 3_600_000);

    return this.uow.run(async () => {
      await this.holds.lock(orgId);
      const existing = await this.holds.activeFor(bookingId);
      if (existing) {
        const p = existing.snapshot();
        if (p.start.getTime() === start.getTime() && p.end.getTime() === end.getTime()) return 'held';
        throw new Error('This booking already holds another time; release it first');
      }
      // A day either side covers the travel gap and any zone's day boundary.
      const from = addDays(localDate(start, timeZone), -1);
      const to = addDays(localDate(new Date(end.getTime() - 1), timeZone), 1);
      const window = [new Date(start.getTime() - DAY_MS), new Date(end.getTime() + DAY_MS)] as const;
      const [closed, daysOff, busy, held] = await Promise.all([
        this.sources.closedDates([orgId], from, to),
        this.sources.daysOff([orgId], from, to),
        busyTimes(this.commitments, this.holds, [orgId], ...window),
        this.holds.active([orgId], ...window),
      ]);
      const now = this.clock.now();
      const verdict = checkSlot(
        { timeZone, hours: schedule.hours, closedDates: new Map(closed.map((c) => [c.date, c.reason])), jobTakers: schedule.jobTakers, busy, daysOff, holds: held },
        { start, end },
        allDay,
        now,
      );
      if (verdict !== 'ok') return verdict;
      await this.holds.insert(SlotHold.place({ id: newId(), orgId, bookingId, start, end, allDay, now }));
      return 'held';
    });
  }

  /**
   * Holds a quote's days when the customer accepts (12.3), one hold per day under the business's
   * lock in the caller's unit of work. The days are the provider's own (any times, up to 180 days
   * ahead, so not the booking form's grid, hours or closed dates); each needs someone who takes jobs
   * free then once every other held booking has its person. A retry with the same days is held once.
   */
  async holdDays(bookingId: string, orgId: string, days: readonly { date: string; start: Date; end: Date }[]): Promise<HoldDaysResult> {
    const [schedule] = await this.sources.schedulesOf([orgId]);
    if (!schedule || days.length === 0) return { result: 'not_offered' };
    const { timeZone } = schedule;
    return this.uow.run(async () => {
      await this.holds.lock(orgId);
      const existing = (await this.holds.allActiveFor(bookingId)).map((h) => h.snapshot());
      if (existing.length > 0) {
        const same = existing.length === days.length && days.every((d) => existing.some((h) => h.start.getTime() === d.start.getTime() && h.end.getTime() === d.end.getTime()));
        if (same) return { result: 'held' };
        throw new Error('This booking already holds other times; release them first');
      }
      const first = days[0]!;
      const last = days.at(-1)!;
      const window = [new Date(first.start.getTime() - DAY_MS), new Date(last.end.getTime() + DAY_MS)] as const;
      const [daysOff, busy, held] = await Promise.all([
        this.sources.daysOff([orgId], addDays(first.date, -1), addDays(last.date, 1)),
        busyTimes(this.commitments, this.holds, [orgId], ...window),
        this.holds.active([orgId], ...window),
      ]);
      const placed = [...held];
      const taken: string[] = [];
      for (const d of days) {
        const proposed = { start: d.start, end: d.end };
        if (canCover(schedule.jobTakers, { busy, daysOff }, placed, proposed, timeZone)) placed.push({ holdId: `${bookingId}:${d.date}`, orgId, bookingId, ...proposed, allDay: false });
        else taken.push(d.date);
      }
      if (taken.length > 0) return { result: 'taken', dates: taken };
      const now = this.clock.now();
      for (const d of days) await this.holds.insert(SlotHold.place({ id: newId(), orgId, bookingId, start: d.start, end: d.end, allDay: false, now }));
      return { result: 'held' };
    });
  }

  /**
   * Pins a held booking to one member (dispatch, 6.4: confirm with an operator, reassign, a removed
   * member's replacement), under the business's lock inside the caller's unit of work. The member
   * must take jobs, be free then (the booking's own time never counts against whoever has it), and
   * pinning them mustn't leave another held booking with nobody free.
   */
  async assign(bookingId: string, memberId: string): Promise<AssignResult> {
    return this.uow.run(async () => {
      const found = await this.holds.activeFor(bookingId);
      if (!found) return { result: 'no_hold' };
      const { orgId, start, end, allDay, memberId: current } = found.snapshot();
      await this.holds.lock(orgId);
      const hold = await this.holds.activeFor(bookingId);
      if (!hold) return { result: 'no_hold' };
      const [schedule] = await this.sources.schedulesOf([orgId]);
      if (!schedule?.jobTakers.includes(memberId)) return { result: 'not_job_taker' };
      const { timeZone } = schedule;
      const window = [new Date(start.getTime() - DAY_MS), new Date(end.getTime() + DAY_MS)] as const;
      const [busyAll, daysOff, unassigned] = await Promise.all([
        busyTimes(this.commitments, this.holds, [orgId], ...window),
        this.sources.daysOff([orgId], addDays(localDate(start, timeZone), -1), addDays(localDate(new Date(end.getTime() - 1), timeZone), 1)),
        this.holds.active([orgId], ...window),
      ]);
      const busy = busyAll.filter((b) => b.jobId !== bookingId);
      const job = { start, end, allDay, jobId: bookingId };
      const conflicts = conflictsOf(memberId, job, { busy, daysOff }, timeZone);
      if (conflicts.length > 0) return { result: 'unavailable', conflicts };
      const others = unassigned.filter((h) => h.bookingId !== bookingId);
      const members = schedule.jobTakers;
      const before = { members, commitments: { busy: current ? [...busy, { jobId: bookingId, memberId: current, start, end, allDay }] : busy, daysOff } };
      const after = { members, commitments: { busy: [...busy, { jobId: bookingId, memberId, start, end, allDay }], daysOff } };
      const stranded = strandedHolds(before, after, others, timeZone);
      if (stranded.length > 0) return { result: 'stranded', bookingIds: stranded.map((h) => h.bookingId) };
      const previousMemberId = hold.assignTo(memberId);
      if (!(await this.holds.saveChange(hold))) return { result: 'no_hold' };
      return { result: 'assigned', previousMemberId };
    });
  }

  /**
   * Pins a quote job's days still to come (holds ending after now) to its person in charge (12.4),
   * under the business's lock inside the caller's unit of work. The member must take jobs and be
   * free on every one of those days (the job's own days never count against them), and pinning
   * them mustn't leave another held booking with nobody free. Days already done keep who did them.
   */
  async assignDays(bookingId: string, memberId: string): Promise<AssignDaysResult> {
    return this.uow.run(async () => {
      const found = await this.holds.allActiveFor(bookingId);
      if (found.length === 0) return { result: 'no_hold' };
      const orgId = found[0]!.snapshot().orgId;
      await this.holds.lock(orgId);
      const now = this.clock.now();
      const all = await this.holds.allActiveFor(bookingId);
      if (all.length === 0) return { result: 'no_hold' };
      const [schedule] = await this.sources.schedulesOf([orgId]);
      if (!schedule?.jobTakers.includes(memberId)) return { result: 'not_job_taker' };
      const { timeZone } = schedule;
      const toCome = all.filter((h) => h.snapshot().end > now);
      // Whoever has the job now: the latest pinned day (all days to come share one person).
      const previousMemberId = [...all].reverse().find((h) => h.snapshot().memberId)?.snapshot().memberId ?? null;
      if (toCome.length === 0) return { result: 'assigned', previousMemberId };
      const days = toCome.map((h) => h.snapshot());
      const first = days[0]!;
      const last = days.at(-1)!;
      const window = [new Date(first.start.getTime() - DAY_MS), new Date(last.end.getTime() + DAY_MS)] as const;
      const [busyAll, daysOff, unassigned] = await Promise.all([
        busyTimes(this.commitments, this.holds, [orgId], ...window),
        this.sources.daysOff([orgId], addDays(localDate(first.start, timeZone), -1), addDays(localDate(new Date(last.end.getTime() - 1), timeZone), 1)),
        this.holds.active([orgId], ...window),
      ]);
      const busy = busyAll.filter((b) => b.jobId !== bookingId);
      const conflicts = new Set<MemberConflict>();
      const dates: string[] = [];
      for (const d of days) {
        const found = conflictsOf(memberId, { start: d.start, end: d.end, allDay: d.allDay, jobId: bookingId }, { busy, daysOff }, timeZone);
        if (found.length === 0) continue;
        found.forEach((c) => conflicts.add(c));
        dates.push(localDate(d.start, timeZone));
      }
      if (dates.length > 0) return { result: 'unavailable', conflicts: [...conflicts], dates };
      const mine = (who: string | null) => days.flatMap((d) => (who ? [{ jobId: bookingId, memberId: who, start: d.start, end: d.end, allDay: d.allDay }] : []));
      const others = unassigned.filter((h) => h.bookingId !== bookingId);
      const members = schedule.jobTakers;
      const current = days[0]!.memberId;
      const before = { members, commitments: { busy: [...busy, ...mine(current)], daysOff } };
      const after = { members, commitments: { busy: [...busy, ...mine(memberId)], daysOff } };
      const stranded = strandedHolds(before, after, others, timeZone);
      if (stranded.length > 0) return { result: 'stranded', bookingIds: [...new Set(stranded.map((h) => h.bookingId))] };
      for (const hold of toCome) {
        hold.assignTo(memberId);
        if (!(await this.holds.saveChange(hold))) return { result: 'no_hold' };
      }
      return { result: 'assigned', previousMemberId };
    });
  }

  /**
   * Whether a booking could move to a new time (a reschedule request, 6.6): offered, and someone
   * who takes jobs is free then (not only whoever has it: accepting picks the operator), its own
   * hold and job not counting against it. No lock and nothing held: accepting re-checks.
   */
  async check(bookingId: string, time: HoldTime): Promise<CheckResult> {
    const hold = await this.holds.activeFor(bookingId);
    if (!hold) return 'no_hold';
    const verdict = await this.evaluate(hold, time, null);
    return verdict.result === 'ok' ? 'free' : verdict.result === 'not_offered' ? 'not_offered' : 'taken';
  }

  /**
   * Moves a booking's hold to a new time under the business's lock, in the caller's unit of work
   * (a Pending booking's new time, or accepting a Booked booking's request). With a member (or the
   * member it is pinned to already) that member must take jobs and be free then, and pinning them
   * mustn't leave another held booking with nobody; otherwise someone must be free.
   */
  async move(bookingId: string, time: HoldTime, memberId?: string): Promise<MoveResult> {
    return this.uow.run(async () => {
      const found = await this.holds.activeFor(bookingId);
      if (!found) return { result: 'no_hold' };
      await this.holds.lock(found.snapshot().orgId);
      const hold = await this.holds.activeFor(bookingId);
      if (!hold) return { result: 'no_hold' };
      const member = memberId ?? hold.snapshot().memberId;
      const verdict = await this.evaluate(hold, time, member);
      if (verdict.result !== 'ok') return verdict;
      hold.moveTo(verdict.span, member);
      if (!(await this.holds.saveChange(hold))) return { result: 'no_hold' };
      return { result: 'moved' };
    });
  }

  private async evaluate(
    hold: SlotHold,
    time: HoldTime,
    memberId: string | null,
  ): Promise<Exclude<MoveResult, { result: 'moved' | 'no_hold' }> | { result: 'ok'; span: { start: Date; end: Date; allDay: boolean } }> {
    const { orgId, bookingId, start: oldStart, end: oldEnd, allDay: oldAllDay, memberId: current } = hold.snapshot();
    const allDay = 'allDay' in time;
    if (!allDay && !(Number.isInteger(time.hours) && time.hours >= 1 && time.hours <= MAX_SLOT_HOURS)) return { result: 'not_offered' };
    const [schedule] = await this.sources.schedulesOf([orgId]);
    if (!schedule) return { result: 'not_offered' };
    const { timeZone } = schedule;
    const start = allDay ? utcAt(time.date, 0, timeZone) : time.start;
    const end = allDay ? utcAt(addDays(time.date, 1), 0, timeZone) : new Date(time.start.getTime() + time.hours * 3_600_000);
    const from = addDays(localDate(start, timeZone), -1);
    const to = addDays(localDate(new Date(end.getTime() - 1), timeZone), 1);
    const window = [new Date(start.getTime() - DAY_MS), new Date(end.getTime() + DAY_MS)] as const;
    const [closed, daysOff, busyAll, heldAll] = await Promise.all([
      this.sources.closedDates([orgId], from, to),
      this.sources.daysOff([orgId], from, to),
      busyTimes(this.commitments, this.holds, [orgId], ...window),
      this.holds.active([orgId], ...window),
    ]);
    // The booking's own time never counts against its new one.
    const busy = busyAll.filter((b) => b.jobId !== bookingId);
    const others = heldAll.filter((h) => h.bookingId !== bookingId);
    const proposed = { timeZone, hours: schedule.hours, closedDates: new Map(closed.map((c) => [c.date, c.reason])), jobTakers: schedule.jobTakers, busy, daysOff, holds: others };
    const verdict = checkSlot(proposed, { start, end }, allDay, this.clock.now());
    if (verdict === 'not_offered') return { result: 'not_offered' };
    const span = { start, end, allDay };
    if (!memberId) return verdict === 'ok' ? { result: 'ok', span } : { result: 'taken' };
    if (!schedule.jobTakers.includes(memberId)) return { result: 'not_job_taker' };
    const conflicts = conflictsOf(memberId, { ...span, jobId: bookingId }, { busy, daysOff }, timeZone);
    if (conflicts.length > 0) return { result: 'unavailable', conflicts };
    const members = schedule.jobTakers;
    const before = { members, commitments: { busy: current ? [...busy, { jobId: bookingId, memberId: current, start: oldStart, end: oldEnd, allDay: oldAllDay }] : busy, daysOff } };
    const after = { members, commitments: { busy: [...busy, { jobId: bookingId, memberId, ...span }], daysOff } };
    const stranded = strandedHolds(before, after, others, timeZone);
    if (stranded.length > 0) return { result: 'stranded', bookingIds: stranded.map((h) => h.bookingId) };
    return { result: 'ok', span };
  }

  /** Reopens the booking's slot (every day of a quote); false when it holds none (released already, or never held). */
  async release(bookingId: string, reason: SlotReleaseReason): Promise<boolean> {
    return this.uow.run(async () => {
      let released = false;
      for (const hold of await this.holds.allActiveFor(bookingId)) {
        if (hold.release(reason, this.clock.now()) && (await this.holds.saveRelease(hold))) released = true;
      }
      return released;
    });
  }
}
