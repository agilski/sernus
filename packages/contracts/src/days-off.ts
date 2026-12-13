import { z } from 'zod';
import { Id, UtcTimestamp } from './common.js';
import { LocalDate, TimeOfDay } from './providers.js';
import { ProviderMemberRole } from './roles.js';

/** One request holds at most this many dates (any dates, not only consecutive). */
export const MAX_DAYS_PER_REQUEST = 14;
/** Days off can be requested from today up to this many days ahead, on the business's calendar. */
export const DAYS_OFF_AHEAD_DAYS = 365;

/** pending: waiting for an Admin or the Owner; withdrawn: cancelled before it was decided. */
export const DayOffStatus = z.enum(['pending', 'approved', 'declined', 'withdrawn']);
export type DayOffStatus = z.infer<typeof DayOffStatus>;

/**
 * Ask for (or set) whole days off. Without `memberId`: for yourself. The Owner's own, and anyone's
 * set by someone who may approve them (the Owner for anyone, an Admin for Operators), apply at
 * once; Operators' and Admins' own wait for approval.
 */
export const CreateDaysOffRequest = z.strictObject({
  memberId: Id.optional(),
  dates: z
    .array(LocalDate)
    .min(1)
    .max(MAX_DAYS_PER_REQUEST)
    .transform((dates) => [...new Set(dates)].sort()),
});
export type CreateDaysOffRequest = z.infer<typeof CreateDaysOffRequest>;

/** Operators see their own requests; Admins and the Owner see the whole team's. */
export const DaysOffQuery = z.strictObject({ status: DayOffStatus.optional(), memberId: Id.optional() });
export type DaysOffQuery = z.infer<typeof DaysOffQuery>;

/** A request and its dates; cancelled dates were removed after approval (past ones stay). */
export const DayOffRequest = z.object({
  id: Id,
  memberId: Id,
  /** Null once the account is deleted. */
  memberName: z.string().nullable(),
  status: DayOffStatus,
  days: z.array(z.object({ date: LocalDate, cancelled: z.boolean() })),
  requestedBy: Id,
  requestedByName: z.string().nullable(),
  requestedAt: UtcTimestamp,
  decidedBy: Id.nullable(),
  decidedByName: z.string().nullable(),
  decidedAt: UtcTimestamp.nullable(),
  /** The caller may approve or decline it (pending, and theirs to manage). */
  canDecide: z.boolean(),
  /** The caller may withdraw it, or remove its upcoming dates. */
  canCancel: z.boolean(),
});
export type DayOffRequest = z.infer<typeof DayOffRequest>;

/** P06 Team Schedule: one day for the whole team. */
export const TeamScheduleQuery = z.strictObject({ date: LocalDate });
export type TeamScheduleQuery = z.infer<typeof TeamScheduleQuery>;

/** A job on the schedule (bookings fill these in Phase 6: status and booking details come then). */
export const ScheduleJob = z.object({ jobId: Id, start: UtcTimestamp, end: UtcTimestamp, allDay: z.boolean() });
export type ScheduleJob = z.infer<typeof ScheduleJob>;

/**
 * Everyone who takes jobs, plus the Owner always (Admins who don't take jobs aren't shown), Owner
 * first. `onLeave`: an approved day off that day. View only; the client draws the travel time
 * after each job and the current-time line.
 */
export const TeamSchedule = z.object({
  date: LocalDate,
  timeZone: z.string(),
  hours: z.object({ opens: TimeOfDay, closes: TimeOfDay }).nullable(),
  closed: z.boolean(),
  closedReason: z.string().nullable(),
  members: z.array(
    z.object({
      memberId: Id,
      name: z.string().nullable(),
      role: ProviderMemberRole,
      onLeave: z.boolean(),
      jobs: z.array(ScheduleJob),
    }),
  ),
});
export type TeamSchedule = z.infer<typeof TeamSchedule>;

/** `error.code` values from the days-off routes. */
export const DaysOffErrorCode = z.enum([
  /** A date before today or more than DAYS_OFF_AHEAD_DAYS ahead (the business's calendar). */
  'DATE_OUT_OF_RANGE',
  /** The member already holds one of these dates in another pending or approved request. */
  'DAY_OFF_EXISTS',
  /** The member has a job on one of these dates: reassign it first. */
  'DAY_HAS_JOBS',
  /** Held bookings would have nobody to take them (`details.bookingIds`): decline or reassign them first. */
  'BOOKINGS_NEED_MEMBER',
  /** Approve or decline: the request was already decided or withdrawn. */
  'NOT_PENDING',
  /** Cancel: every date of the approved request is in the past. */
  'NOTHING_UPCOMING',
  /** Cancel: the request was declined or withdrawn. */
  'REQUEST_CLOSED',
]);
export type DaysOffErrorCode = z.infer<typeof DaysOffErrorCode>;
