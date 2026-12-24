import { z } from 'zod';
import { BookingAddressInput, BookingChange, SeenVersion } from './booking.js';
import type { BriefFieldDefinition } from './catalog.js';
import { Id, Rupiah, UtcTimestamp } from './common.js';
import { LocalDate } from './providers.js';

export { BriefQuestion, DepositView, QuoteBriefView, QuoteScheduleDay, QuoteTermsTemplate, QuoteView } from './quote-brief.js';
import { DepositView, QuoteScheduleDay, QuoteTermsTemplate, QuoteView } from './quote-brief.js';
import { InvoiceLineInput, INVOICE_LINES_MAX } from './billing.js';

/**
 * Service by Quote, the request (roadmap 12.1, decided 2026-12-29). One provider per request: a
 * named quote service or a custom request under the customer's project name. The brief: a start
 * date and days in a row, where, an optional budget range, notes, the category's extra questions
 * and up to 5 reference files. Requests hold no time in the provider's calendar.
 */
export const QUOTE_MAX_DAYS = 14;
/** The first date can be at most this many days after today (the provider's calendar). */
export const QUOTE_HORIZON_DAYS = 180;
export const QUOTE_BRIEF_FILES_MAX = 5;
export const QUOTE_PROJECT_NAME_MAX = 80;
export const QUOTE_NOTES_MAX = 1000;
/** A text answer to a brief question. */
export const BRIEF_TEXT_MAX = 200;
/** Budget ends, whole Rupiah (prices are 32-bit integers). */
export const QUOTE_BUDGET_MAX = 1_000_000_000;

const budgetEnd = Rupiah.max(QUOTE_BUDGET_MAX);

/** Either end may be left out ("Up to Rp 10.000.000"); with both, the top isn't below the bottom. */
export const QuoteBudget = z
  .strictObject({ min: budgetEnd.nullish(), max: budgetEnd.nullish() })
  .transform((b) => ({ min: b.min ?? null, max: b.max ?? null }))
  .refine((b) => b.min !== null || b.max !== null, { message: 'Give at least one end of the budget' })
  .refine((b) => b.min === null || b.max === null || b.min <= b.max, { message: 'The top of the budget is below the bottom', path: ['max'] });
export type QuoteBudget = z.infer<typeof QuoteBudget>;

/** Answers to the category's brief questions, by key: numbers or text (checked against the category). */
export const BriefAnswers = z.record(z.string().min(1).max(40), z.union([z.number(), z.string().max(1000)]));
export type BriefAnswers = z.infer<typeof BriefAnswers>;

const brief = {
  startDate: LocalDate,
  days: z.number().int().min(1).max(QUOTE_MAX_DAYS),
  address: BookingAddressInput,
  budget: QuoteBudget.nullish().transform((b) => b ?? null),
  notes: z
    .string()
    .trim()
    .max(QUOTE_NOTES_MAX)
    .nullish()
    .transform((n) => (n ? n : null)),
  answers: BriefAnswers.default({}),
  fileIds: z
    .array(Id)
    .max(QUOTE_BRIEF_FILES_MAX * 2)
    .default([])
    .transform((ids) => [...new Set(ids)])
    .refine((ids) => ids.length <= QUOTE_BRIEF_FILES_MAX, { message: `At most ${QUOTE_BRIEF_FILES_MAX} files` }),
};

const projectName = z.string().trim().min(2).max(QUOTE_PROJECT_NAME_MAX);

/** C06 Quote Request / Form: `serviceId` for a named quote service, `projectName` for a custom request. */
export const CreateQuoteRequest = z
  .strictObject({ providerId: Id, serviceId: Id.optional(), projectName: projectName.optional(), ...brief })
  .refine((b) => (b.serviceId === undefined) !== (b.projectName === undefined), {
    message: 'Pick a quote service, or name the project for a custom request',
    path: ['serviceId'],
  });
export type CreateQuoteRequest = z.infer<typeof CreateQuoteRequest>;

/** C06 Quote Request / Form – Edit brief: the whole brief again while Quote requested (a custom request's name too). */
export const EditQuoteBriefRequest = z.strictObject({ version: SeenVersion, projectName: projectName.optional(), ...brief });
export type EditQuoteBriefRequest = z.infer<typeof EditQuoteBriefRequest>;

/** Why a quote request (or a brief edit) was refused (422, `error.code`), besides ONGOING_SERVICE and OUT_OF_AREA. */
export const QuoteRequestErrorCode = z.enum([
  /** Starts within 6 hours, sooner than the service's minimum notice, or past 180 days. */
  'QUOTE_DATE_NOT_OFFERED',
  /** `details.problems`: answers that don't fit the category's questions. */
  'BRIEF_INVALID',
  /** A file isn't one of the customer's own uploaded brief files, free to use. */
  'FILE_INVALID',
  /** The service isn't a quote service of this provider, or it is paused. */
  'SERVICE_UNAVAILABLE',
  /** A named service's request can't be renamed (custom requests only). */
  'PROJECT_NAME_NOT_ALLOWED',
]);
export type QuoteRequestErrorCode = z.infer<typeof QuoteRequestErrorCode>;


export type BriefProblem = { key: string; problem: 'required' | 'unknown' | 'not_a_number' | 'not_text' | 'too_small' | 'too_large' | 'too_long' };

/** Checks answers against the category's brief questions; empty when they fit. A blank text answer counts as none. */
export const checkBriefAnswers = (fields: readonly BriefFieldDefinition[], answers: Readonly<Record<string, unknown>>): BriefProblem[] => {
  const problems: BriefProblem[] = [];
  const known = new Set(fields.map((f) => f.key));
  for (const field of fields) {
    const value = answers[field.key];
    const blank = value === undefined || value === null || (typeof value === 'string' && value.trim() === '');
    if (blank) {
      if (field.required) problems.push({ key: field.key, problem: 'required' });
      continue;
    }
    if (field.type === 'number') {
      if (typeof value !== 'number' || !Number.isInteger(value)) problems.push({ key: field.key, problem: 'not_a_number' });
      else if (field.min !== undefined && value < field.min) problems.push({ key: field.key, problem: 'too_small' });
      else if (field.max !== undefined && value > field.max) problems.push({ key: field.key, problem: 'too_large' });
    } else if (typeof value !== 'string') problems.push({ key: field.key, problem: 'not_text' });
    else if (value.trim().length > BRIEF_TEXT_MAX) problems.push({ key: field.key, problem: 'too_long' });
  }
  for (const key of Object.keys(answers)) if (!known.has(key)) problems.push({ key, problem: 'unknown' });
  return problems;
};

/** Answers as stored: known keys only, text trimmed, blanks dropped (after `checkBriefAnswers` passed). */
export const cleanBriefAnswers = (fields: readonly BriefFieldDefinition[], answers: Readonly<Record<string, unknown>>): Record<string, number | string> => {
  const out: Record<string, number | string> = {};
  for (const f of fields) {
    const v = answers[f.key];
    if (typeof v === 'number') out[f.key] = v;
    else if (typeof v === 'string' && v.trim()) out[f.key] = v.trim();
  }
  return out;
};

/**
 * Quotes and terms (roadmap 12.2, decided 2026-12-30). The provider sends lines (the invoice's
 * limits), their own working days with times (1–14, may differ from the request), an optional
 * deposit, the terms and an expiry; each change is a new revision with its own expiry, and the
 * customer sees only the latest.
 */
export const QUOTE_DEPOSIT_PERCENTS = [10, 20, 30, 40, 50] as const;
export const QUOTE_TERMS_MAX = 2000;
/** The builder's expiry starts this many days after sending (never past the cutoff before the first day). */
export const QUOTE_EXPIRY_DEFAULT_DAYS = 3;

/** The deposit: `percent` of the total (the admin fee included once), rounded up to Rp 1.000, never above the total. */
export const depositAmount = (total: number, percent: number): number => Math.min(total, Math.ceil((total * percent) / 100 / 1000) * 1000);

const termsBody = z.string().trim().min(1).max(QUOTE_TERMS_MAX);

/**
 * P03 Build quote / Revise: the whole quote each time, with the `version` the screen showed. The days
 * come back in date order; `saveTerms` also puts this text in the provider's one saved slot.
 */
export const SendQuoteRequest = z.strictObject({
  version: SeenVersion,
  lines: z.array(InvoiceLineInput).min(1).max(INVOICE_LINES_MAX),
  schedule: z
    .array(QuoteScheduleDay)
    .min(1)
    .max(QUOTE_MAX_DAYS)
    .transform((days) => [...days].sort((a, b) => a.date.localeCompare(b.date)))
    .refine((days) => new Set(days.map((d) => d.date)).size === days.length, { message: 'Each day once' }),
  deposit: z
    .strictObject({ percent: z.union(QUOTE_DEPOSIT_PERCENTS.map((p) => z.literal(p))) })
    .nullish()
    .transform((d) => d ?? null),
  terms: z.strictObject({ template: QuoteTermsTemplate, body: termsBody }),
  expiresAt: UtcTimestamp,
  saveTerms: z.boolean().default(false),
});
export type SendQuoteRequest = z.infer<typeof SendQuoteRequest>;

/**
 * After Send or Revise: the booking (Quote sent), the quote, and the days nobody who takes jobs is
 * free (a warning: it was still sent; accepting needs someone free).
 */
export const SentQuote = BookingChange.extend({ quote: QuoteView, busyDates: z.array(LocalDate) });
export type SentQuote = z.infer<typeof SentQuote>;

/** Why a quote was refused (422, `error.code`). */
export const QuoteErrorCode = z.enum([
  /** Sent after the request's cutoff (6 hours before its first requested date). */
  'QUOTE_TOO_LATE',
  /** A day before today, past 180 days, or starting so soon that no expiry fits before the cutoff. */
  'QUOTE_SCHEDULE_INVALID',
  /** The expiry is past, or later than 6 hours before the first day (`details.latest`). */
  'QUOTE_EXPIRY_INVALID',
  /** Nothing to pay, or over Rp 1.000.000.000. */
  'QUOTE_EMPTY',
  'QUOTE_TOO_LARGE',
]);
export type QuoteErrorCode = z.infer<typeof QuoteErrorCode>;

/** The Owner's or an Admin's one saved terms text ("My saved terms"); saving replaces it. */
export const SaveQuoteTermsRequest = z.strictObject({ body: termsBody });
export type SaveQuoteTermsRequest = z.infer<typeof SaveQuoteTermsRequest>;

/** P03 terms picker: the Sernus templates and the saved slot (null until something is saved). */
export const QuoteTermsOptions = z.object({
  templates: z.array(z.object({ template: z.enum(['flexible', 'standard', 'strict']), body: z.string() })),
  saved: z.object({ body: z.string(), updatedAt: UtcTimestamp }).nullable(),
});
export type QuoteTermsOptions = z.infer<typeof QuoteTermsOptions>;

/**
 * Accept and deposit (roadmap 12.3, decided 2026-12-31). The customer accepts the latest revision
 * and agrees to its terms; the quote's days are held then. With a deposit it waits as Deposit due:
 * the proof must come within 24 hours and no later than 6 hours before the first day, or it
 * auto-cancels. A rejected proof gives 6 more hours (the old deadline if later), still capped. While
 * a proof waits nothing expires; the Owner or an Admin confirms it (→ Booked) or rejects it.
 */
export const DEPOSIT_PAY_HOURS = 24;
export const DEPOSIT_RETRY_HOURS = 6;
/** The customer is reminded this many hours before the deposit deadline. */
export const DEPOSIT_REMINDER_HOURS_BEFORE = [12, 2] as const;
const HOUR_MS = 3_600_000;
const earliest = (a: Date, b: Date) => (a.getTime() <= b.getTime() ? a : b);

/** Accepting: 24 hours from now, capped at `latest` (6 hours before the first day). */
export const depositDueBy = (now: Date, latest: Date): Date => earliest(new Date(now.getTime() + DEPOSIT_PAY_HOURS * HOUR_MS), latest);
/** After a rejection: the later of the old deadline and 6 hours from now, capped at `latest`. */
export const depositRetryDueBy = (now: Date, dueBy: Date, latest: Date): Date =>
  earliest(new Date(Math.max(dueBy.getTime(), now.getTime() + DEPOSIT_RETRY_HOURS * HOUR_MS)), latest);
/** The customer's reminders before `dueBy` still to come after `now`. */
export const depositReminderTimes = (now: Date, dueBy: Date): Date[] =>
  DEPOSIT_REMINDER_HOURS_BEFORE.map((h) => new Date(dueBy.getTime() - h * HOUR_MS)).filter((t) => t > now);

/** The provider's reminders of a waiting deposit proof (never auto-cancelled): 2 hours after it is sent, and at `latest` (6 hours before the first day). */
export const DEPOSIT_CONFIRM_REMINDER_HOURS = 2;
export const depositConfirmReminderTimes = (sentAt: Date, latest: Date): Date[] => {
  const first = new Date(sentAt.getTime() + DEPOSIT_CONFIRM_REMINDER_HOURS * HOUR_MS);
  return first < latest ? [first, latest] : [latest];
};

/** C06 Accept: the revision the customer saw (an older one is refused) and the terms agreed. */
export const AcceptQuoteRequest = z.strictObject({
  version: SeenVersion,
  revision: z.number().int().min(1),
  termsAccepted: z.literal(true),
});
export type AcceptQuoteRequest = z.infer<typeof AcceptQuoteRequest>;


/** After accepting: Deposit due (with the deposit) or Booked. */
export const AcceptedQuote = BookingChange.extend({ deposit: DepositView.nullable() });
export type AcceptedQuote = z.infer<typeof AcceptedQuote>;

/** Why accepting or paying the deposit was refused (422, `error.code`). */
export const AcceptErrorCode = z.enum([
  /** A newer revision was sent ("A newer quote is available"; `details.latest`). */
  'QUOTE_REVISION_STALE',
  /** Past the quote's expiry. */
  'QUOTE_EXPIRED',
  /** Nobody who takes jobs is free on some of the days (`details.dates`): ask the provider for new days. */
  'QUOTE_DAYS_TAKEN',
  /** The deposit deadline passed. */
  'DEPOSIT_OVERDUE',
  /** A deposit proof is waiting for the provider: nothing else until it is confirmed or rejected. */
  'DEPOSIT_PROOF_WAITING',
  /** The deposit was paid: the booking is locked in the app ("Cancel or change" opens chat). */
  'DEPOSIT_PAID',
  /** Quote jobs aren't rescheduled in the app; changes go through chat. */
  'QUOTE_NO_RESCHEDULE',
]);
export type AcceptErrorCode = z.infer<typeof AcceptErrorCode>;
