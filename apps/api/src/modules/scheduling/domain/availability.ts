import { BOOKING_HORIZON_DAYS, BOOKING_LEAD_MINUTES, SLOT_MINUTES, TRAVEL_GAP_MINUTES, type AvailabilityDay } from '@sernus/contracts';
import { addDays, localDate, utcAt, weekdayOf } from '../../../shared/domain/zoned-time.js';
import { conflictsOf } from './member-availability.js';

/** One open weekday, in minutes of the business's day. */
export interface WeeklyHours {
  weekday: number;
  opensMinute: number;
  closesMinute: number;
}

/** A member's job (from bookings, Phase 6). An all-day job takes the member's whole day(s). */
export interface BusyTime {
  jobId: string;
  memberId: string;
  start: Date;
  end: Date;
  allDay: boolean;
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

const GAP_MS = TRAVEL_GAP_MINUTES * 60_000;
/** Members off that day are already left out of `working`. */
const NO_DAYS_OFF: readonly { memberId: string; date: string }[] = [];

export const groupBy = <T>(items: readonly T[], key: (item: T) => string): Map<string, T[]> => {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    const group = groups.get(k);
    if (group) group.push(item);
    else groups.set(k, [item]);
  }
  return groups;
};

const clock = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;

/**
 * Free slots per day (product.md → Location, distance and availability): hourly starts from opening
 * while the hour fits before closing, on open days that aren't closed dates, starting at least
 * 2 hours from now and within 30 days (today included); free while at least one member who takes
 * jobs could take it (BK-11): not off that day, no all-day job that day, no job in those hours and
 * an hour of travel time either side (`conflictsOf`, the rule the assign pickers use too).
 */
export const availableDays = (schedule: Schedule, window: { from: string; days: number; now: Date }): AvailabilityDay[] => {
  const today = localDate(window.now, schedule.timeZone);
  const lastDay = addDays(today, BOOKING_HORIZON_DAYS - 1);
  const earliest = window.now.getTime() + BOOKING_LEAD_MINUTES * 60_000;
  const busyBy = groupBy(schedule.busy, (b) => b.memberId);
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
    // Only jobs that reach into this day (travel time included) can affect its slots; an all-day
    // job is stored inside its day, so it reaches it too.
    const dayStart = utcAt(date, 0, schedule.timeZone).getTime() - GAP_MS;
    const dayEnd = utcAt(addDays(date, 1), 0, schedule.timeZone).getTime() + GAP_MS;
    const near = new Map(working.map((m) => [m, (busyBy.get(m) ?? []).filter((b) => b.start.getTime() < dayEnd && b.end.getTime() > dayStart)]));
    // A member with no job near this day is free all day: most providers, most days.
    const idle = working.some((m) => near.get(m)!.length === 0);
    for (let minute = open.opensMinute; minute + SLOT_MINUTES <= open.closesMinute; minute += SLOT_MINUTES) {
      const start = utcAt(date, minute, schedule.timeZone);
      if (start.getTime() < earliest) continue;
      const slot = { start, end: new Date(start.getTime() + SLOT_MINUTES * 60_000) };
      const free = idle || working.some((m) => conflictsOf(m, slot, { busy: near.get(m)!, daysOff: NO_DAYS_OFF }, schedule.timeZone).length === 0);
      if (free) day.slots.push({ start: start.toISOString(), time: clock(minute) });
    }
  }
  return result;
};
