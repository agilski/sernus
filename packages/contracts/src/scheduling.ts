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

/** The When filter's Time of day: [from, to) in minutes of the provider's day. */
export const TimeOfDayFilter = z.enum(['morning', 'afternoon', 'evening']);
export type TimeOfDayFilter = z.infer<typeof TimeOfDayFilter>;
export const TIME_OF_DAY_MINUTES: Record<TimeOfDayFilter, readonly [number, number]> = {
  morning: [0, 12 * 60],
  afternoon: [12 * 60, 17 * 60],
  evening: [17 * 60, 24 * 60],
};

/** The booking form's pickers: free slots from `from` (default today) for `days` days. */
export const AvailabilityQuery = z.strictObject({
  from: LocalDate.optional(),
  days: z.coerce.number().int().min(1).max(BOOKING_HORIZON_DAYS).default(7),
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
