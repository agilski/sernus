import { z } from 'zod';
import { Id, UtcTimestamp } from './common.js';
import { BriefFieldType, LocalizedText, Slug } from './catalog.js';
import { LocalDate, TimeOfDay } from './providers.js';

/** A brief question as it was asked: its key, type and wording (copied into the brief, 13.3). */
export const BriefQuestion = z.strictObject({ key: Slug, type: BriefFieldType, label: LocalizedText });
export type BriefQuestion = z.infer<typeof BriefQuestion>;

/** The brief as both sides see it in the booking detail. Provider-written and customer-written text isn't translated. */
export const QuoteBriefView = z.object({
  /** A custom request (no service): the provider sees `projectName`, labelled Custom request. */
  custom: z.boolean(),
  projectName: z.string().nullable(),
  startDate: LocalDate,
  days: z.number().int(),
  budget: z.object({ min: z.number().int().nullable(), max: z.number().int().nullable() }).nullable(),
  /** The category's questions as they were when the brief was sent (or last edited), in order. */
  questions: z.array(BriefQuestion),
  answers: z.record(z.string(), z.union([z.number(), z.string()])),
  /** Reference files (open with GET /media/:id). */
  fileIds: z.array(Id),
});
export type QuoteBriefView = z.infer<typeof QuoteBriefView>;

/** Where a quote's terms text started: a Sernus template, the provider's saved terms, or their own words. */
export const QuoteTermsTemplate = z.enum(['flexible', 'standard', 'strict', 'saved', 'custom']);
export type QuoteTermsTemplate = z.infer<typeof QuoteTermsTemplate>;

/** One working day of a quote: a date on the provider's calendar, from `start` to `end` (half hours). */
export const QuoteScheduleDay = z
  .strictObject({ date: LocalDate, start: TimeOfDay, end: TimeOfDay })
  .refine((d) => d.end > d.start, { message: 'A day ends after it starts', path: ['end'] });
export type QuoteScheduleDay = z.infer<typeof QuoteScheduleDay>;

/**
 * A sent quote as both sides see it: the latest revision only (decided 2026-12-30). Lines, Subtotal,
 * the admin fee once (struck through while waived), Total, the deposit (null when off), the days,
 * the terms the customer agrees to, and until when it can be accepted. Provider-written text isn't translated.
 */
export const QuoteView = z.object({
  revision: z.number().int(),
  lines: z.array(z.object({ description: z.string(), qty: z.number().int(), unitPrice: z.number().int(), amount: z.number().int() })),
  subtotal: z.number().int(),
  adminFee: z.number().int(),
  adminFeeWaived: z.boolean(),
  adminFeeCharged: z.number().int(),
  total: z.number().int(),
  deposit: z.object({ percent: z.number().int(), amount: z.number().int() }).nullable(),
  schedule: z.array(z.object({ date: LocalDate, start: z.string(), end: z.string() })),
  terms: z.object({ template: QuoteTermsTemplate, body: z.string() }),
  expiresAt: z.string(),
  sentAt: z.string(),
});
export type QuoteView = z.infer<typeof QuoteView>;

/** A quote's deposit on the booking: `dueBy` is null while a proof waits or once paid. */
export const DepositView = z.object({
  amount: z.number().int(),
  /** What is left after the deposit: the accepted quote's total minus the deposit (the final invoice can change it). */
  balance: z.number().int(),
  dueBy: UtcTimestamp.nullable(),
  proofWaiting: z.boolean(),
  paidAt: UtcTimestamp.nullable(),
});
export type DepositView = z.infer<typeof DepositView>;
