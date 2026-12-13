import { MemberConflict, TRAVEL_GAP_MINUTES } from '@sernus/contracts';
import { addDays, localDate } from '../../../shared/domain/zoned-time.js';
import type { BusyTime } from './availability.js';

/** What already holds members' time: their jobs and whole days off. */
export interface Commitments {
  busy: readonly BusyTime[];
  daysOff: readonly { memberId: string; date: string }[];
}

/**
 * A time to fill: a free slot, or a job being assigned. `jobId` names a job being reassigned, so
 * its own time doesn't clash with itself; `allDay` (a full-day job) needs the member's whole day.
 */
export interface Proposed {
  start: Date;
  end: Date;
  jobId?: string;
  allDay?: boolean;
}

const GAP_MS = TRAVEL_GAP_MINUTES * 60_000;
const ORDER = MemberConflict.options;

/** Dates already worked out, by zone and time: a slot or job is checked many times. Bounded. */
const coveredDates = new Map<string, string[]>();
const MAX_COVERED = 50_000;

/** The local dates a time covers (its end is exclusive). */
const datesOf = (start: Date, end: Date, timeZone: string): string[] => {
  const key = `${timeZone}|${start.getTime()}|${end.getTime()}`;
  const known = coveredDates.get(key);
  if (known) return known;
  if (coveredDates.size >= MAX_COVERED) coveredDates.clear();
  const dates = computeDates(start, end, timeZone);
  coveredDates.set(key, dates);
  return dates;
};

const computeDates = (start: Date, end: Date, timeZone: string): string[] => {
  const last = localDate(new Date(Math.max(start.getTime(), end.getTime() - 1)), timeZone);
  const dates: string[] = [];
  for (let date = localDate(start, timeZone); date <= last; date = addDays(date, 1)) dates.push(date);
  return dates;
};

const othersOf = (memberId: string, proposed: Proposed, commitments: Commitments) =>
  commitments.busy.filter((b) => b.memberId === memberId && (proposed.jobId === undefined || b.jobId !== proposed.jobId));

/**
 * Why a member can't take this time (product.md → Team and scheduling → Scheduling rules), most
 * important first; empty when they can. On leave: a whole day off on a day it covers. All-day job:
 * one of theirs falls on any of those days. Overlap: another job in the same hours (or, for a new
 * all-day job, any job that day). Travel gap: less than an hour between it and another job;
 * exactly an hour is enough. The free slots and the assign pickers use this same rule.
 */
export const conflictsOf = (memberId: string, proposed: Proposed, commitments: Commitments, timeZone: string): MemberConflict[] => {
  const dates = datesOf(proposed.start, proposed.end, timeZone);
  const found = new Set<MemberConflict>();
  if (commitments.daysOff.some((o) => o.memberId === memberId && dates.includes(o.date))) found.add('on_leave');
  const start = proposed.start.getTime();
  const end = proposed.end.getTime();
  for (const b of othersOf(memberId, proposed, commitments)) {
    const sameDay = datesOf(b.start, b.end, timeZone).some((d) => dates.includes(d));
    const overlaps = b.start.getTime() < end && b.end.getTime() > start;
    if (b.allDay && (sameDay || overlaps)) found.add('all_day_job');
    else if (overlaps || (proposed.allDay && sameDay)) found.add('overlap');
    else if (b.start.getTime() < end + GAP_MS && b.end.getTime() + GAP_MS > start) found.add('travel_gap');
  }
  return ORDER.filter((c) => found.has(c));
};

/** The "busy" warning: how many of the member's other jobs fall on the days this time covers. */
export const otherJobsOnDays = (memberId: string, proposed: Proposed, commitments: Commitments, timeZone: string): number => {
  const dates = datesOf(proposed.start, proposed.end, timeZone);
  return othersOf(memberId, proposed, commitments).filter((b) => datesOf(b.start, b.end, timeZone).some((d) => dates.includes(d))).length;
};
