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
export const BookingReference = z.string().regex(/^SRN-\d{4}-\d{4,5}$/);

export const CursorPage = <T extends z.ZodType>(item: T) =>
  z.object({
    items: z.array(item),
    nextCursor: z.string().nullable(),
  });

/**
 * Every error response: `{ error: { code, message, requestId?, issues?, details? } }`.
 * `code` is stable and machine-readable (VALIDATION_FAILED, NOT_FOUND, FORBIDDEN, CONFLICT,
 * RULE_VIOLATION, INTERNAL_ERROR, IDEMPOTENCY_KEY_IN_USE, …); `message` is for logs and
 * developers, clients show their own translated text per `code`.
 */
export const ApiError = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    requestId: z.string().optional(),
    /** Field problems for VALIDATION_FAILED; `path` is dot-separated (`address.line`, `0.qty`). */
    issues: z.array(z.object({ path: z.string(), message: z.string() })).optional(),
    /** Extra data for some codes, e.g. CONFLICT → `{ changedBy: { name } }`. */
    details: z.record(z.string(), z.unknown()).optional(),
  }),
});
export type ApiError = z.infer<typeof ApiError>;
