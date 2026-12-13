import { Inject, Injectable } from '@nestjs/common';
import { MAX_SLOT_HOURS, type SlotReleaseReason } from '@sernus/contracts';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { UNIT_OF_WORK, type UnitOfWork } from '../../../shared/application/unit-of-work.js';
import { newId } from '../../../shared/domain/id.js';
import { addDays, localDate, utcAt } from '../../../shared/domain/zoned-time.js';
import { checkSlot } from '../domain/availability.js';
import { SlotHold } from '../domain/slot-hold.js';
import { ScheduleSources } from './ports/schedule-source.js';
import { SLOT_HOLD_REPOSITORY, type SlotHoldRepository } from './ports/slot-hold.repository.js';
import { TEAM_COMMITMENTS, type TeamCommitments } from './ports/team-commitments.port.js';

/** A standard booking's time: a start and its hours (quantity × the service's hours), or a full day. */
export type HoldRequest =
  | { bookingId: string; orgId: string; start: Date; hours: number }
  | { bookingId: string; orgId: string; date: string; allDay: true };

export type HoldResult = 'held' | 'taken' | 'not_offered';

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
        this.commitments.busy([orgId], ...window),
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

  /** Reopens the booking's slot; false when it holds none (released already, or never held). */
  async release(bookingId: string, reason: SlotReleaseReason): Promise<boolean> {
    return this.uow.run(async () => {
      const hold = await this.holds.activeFor(bookingId);
      if (!hold || !hold.release(reason, this.clock.now())) return false;
      return this.holds.saveRelease(hold);
    });
  }
}
