import { z } from 'zod';
import { UtcTimestamp } from './common.js';
import { LocalDate, TimeOfDay } from './providers.js';

/** Standard bookings start on the hour from opening (08:30 opens → 08:30, 09:30 …). */
export const SLOT_MINUTES = 60;
/** A slot must start at least this long after now (time to confirm and travel). */
export const BOOKING_LEAD_MINUTES = 120;
/** Customers book today and the next 29 days, in the provider's time zone. */
export const BOOKING_HORIZON_DAYS = 30;
/** Card label "Available today … Full this week" looks this many days ahead. */
export const LABEL_DAYS = 7;
/** Travel time a member keeps before and after each job; exactly this much between jobs is enough. */
export const TRAVEL_GAP_MINUTES = 60;
/** The longest timed booking a slot is checked for (quantity × hours); longer work is a quote. */
export const MAX_SLOT_HOURS = 24;

/** Why a booking's slot hold ended (the slot reopens). */
export const SlotReleaseReason = z.enum(['cancelled', 'declined', 'auto_cancelled']);
export type SlotReleaseReason = z.infer<typeof SlotReleaseReason>;

/**
 * Why a member can't take a job (pickers grey them out and say why), most important first:
 * a whole day off, an all-day job that day, overlapping hours, less than an hour of travel time.
 */
export const MemberConflict = z.enum(['on_leave', 'all_day_job', 'overlap', 'travel_gap']);
export type MemberConflict = z.infer<typeof MemberConflict>;

/**
 * A member in the assign pickers (assign operator, assign PIC, replacement): everyone who takes
 * jobs. `conflicts` non-empty greys them out; `otherJobsThatDay` > 0 on a free member is the
 * "busy" warning ("2 other jobs today").
 */
export const JobCandidate = z.object({
  memberId: z.string(),
  available: z.boolean(),
  conflicts: z.array(MemberConflict),
  otherJobsThatDay: z.number().int().nonnegative(),
});
export type JobCandidate = z.infer<typeof JobCandidate>;

/** The When filter's Time of day: [from, to) in minutes of the provider's day. */
export const TimeOfDayFilter = z.enum(['morning', 'afternoon', 'evening']);
export type TimeOfDayFilter = z.infer<typeof TimeOfDayFilter>;
export const TIME_OF_DAY_MINUTES: Record<TimeOfDayFilter, readonly [number, number]> = {
  morning: [0, 12 * 60],
  afternoon: [12 * 60, 17 * 60],
  evening: [17 * 60, 24 * 60],
};

/**
 * The booking form's pickers: free slots from `from` (default today) for `days` days, for a
 * booking of `hours` (quantity × the service's hours; default 1): only starts whose whole span
 * someone who takes jobs can cover.
 */
export const AvailabilityQuery = z.strictObject({
  from: LocalDate.optional(),
  days: z.coerce.number().int().min(1).max(BOOKING_HORIZON_DAYS).default(7),
  hours: z.coerce.number().int().min(1).max(MAX_SLOT_HOURS).default(1),
});
export type AvailabilityQuery = z.infer<typeof AvailabilityQuery>;

/** A free start time: the instant, and the same time on the provider's clock. */
export const FreeSlot = z.object({ start: UtcTimestamp, time: TimeOfDay });
export type FreeSlot = z.infer<typeof FreeSlot>;

/**
 * One day for the pickers. `closed`: a closed date (shown as "Closed", with its optional reason);
 * `hours` null: not open that weekday or closed. No slots on an open day: all taken, too soon, or
 * past the 30-day horizon.
 */
export const AvailabilityDay = z.object({
  date: LocalDate,
  hours: z.object({ opens: TimeOfDay, closes: TimeOfDay }).nullable(),
  closed: z.boolean(),
  closedReason: z.string().nullable(),
  slots: z.array(FreeSlot),
});
export type AvailabilityDay = z.infer<typeof AvailabilityDay>;

export const ProviderAvailability = z.object({ timeZone: z.string(), days: z.array(AvailabilityDay) });
export type ProviderAvailability = z.infer<typeof ProviderAvailability>;
