import { BOOKING_HORIZON_DAYS, BOOKING_LEAD_MINUTES, SLOT_MINUTES, type AvailabilityDay } from '@sernus/contracts';
import { addDays, localDate, utcAt, weekdayOf } from '../../../shared/domain/zoned-time.js';

/** One open weekday, in minutes of the business's day. */
export interface WeeklyHours {
  weekday: number;
  opensMinute: number;
  closesMinute: number;
}

/** A member's job time (from bookings, Phase 6); 5.2 adds the travel gap. */
export interface BusyTime {
  memberId: string;
  start: Date;
  end: Date;
}

/** What decides a business's free slots. */
export interface Schedule {
  timeZone: string;
  hours: readonly WeeklyHours[];
  /** Closed dates in the business's zone, with their optional reason. */
  closedDates: ReadonlyMap<string, string | null>;
  /** Members who take jobs: every Operator, plus the Owner and Admins who switched Takes jobs on. */
  jobTakers: readonly string[];
  busy: readonly BusyTime[];
  /** Whole days off (5.3). */
  daysOff: readonly { memberId: string; date: string }[];
}

const clock = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;

/**
 * Free slots per day (product.md → Location, distance and availability): hourly starts from opening
 * while the hour fits before closing, on open days that aren't closed dates, starting at least
 * 2 hours from now and within 30 days (today included); free while at least one member who takes
 * jobs is neither busy then nor off that day (BK-11).
 */
export const availableDays = (schedule: Schedule, window: { from: string; days: number; now: Date }): AvailabilityDay[] => {
  const today = localDate(window.now, schedule.timeZone);
  const lastDay = addDays(today, BOOKING_HORIZON_DAYS - 1);
  const earliest = window.now.getTime() + BOOKING_LEAD_MINUTES * 60_000;
  const result: AvailabilityDay[] = [];

  for (let i = 0; i < window.days; i += 1) {
    const date = addDays(window.from, i);
    const closed = schedule.closedDates.has(date);
    const open = closed ? undefined : schedule.hours.find((h) => h.weekday === weekdayOf(date));
    const day: AvailabilityDay = {
      date,
      hours: open ? { opens: clock(open.opensMinute), closes: clock(open.closesMinute) } : null,
      closed,
      closedReason: closed ? (schedule.closedDates.get(date) ?? null) : null,
      slots: [],
    };
    result.push(day);
    if (!open || date < today || date > lastDay) continue;

    const working = schedule.jobTakers.filter((m) => !schedule.daysOff.some((o) => o.memberId === m && o.date === date));
    for (let minute = open.opensMinute; minute + SLOT_MINUTES <= open.closesMinute; minute += SLOT_MINUTES) {
      const start = utcAt(date, minute, schedule.timeZone);
      if (start.getTime() < earliest) continue;
      const end = start.getTime() + SLOT_MINUTES * 60_000;
      const free = working.some((m) => !schedule.busy.some((b) => b.memberId === m && b.start.getTime() < end && b.end.getTime() > start.getTime()));
      if (free) day.slots.push({ start: start.toISOString(), time: clock(minute) });
    }
  }
  return result;
};
