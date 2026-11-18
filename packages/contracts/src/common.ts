import { z } from 'zod';

/** UUIDv7 ids (time-sortable) are used for every entity. */
export const Id = z.uuid();
export type Id = z.infer<typeof Id>;

/** All money is stored and sent as integer Rupiah, never floats. */
export const Rupiah = z.number().int().nonnegative();
export type Rupiah = z.infer<typeof Rupiah>;

/** Timestamps travel as ISO-8601 strings in UTC; clients convert to local time. */
export const UtcTimestamp = z.iso.datetime();

/**
 * Human-friendly booking reference: SRN-YYMM-NNNN, e.g. SRN-2611-4821
 * (YYMM = year and month the booking was created, NNNN = sequence).
 */
export const BookingReference = z.string().regex(/^SRN-\d{4}-\d{4}$/);

export const CursorPage = <T extends z.ZodType>(item: T) =>
  z.object({
    items: z.array(item),
    nextCursor: z.string().nullable(),
  });
