import { z } from 'zod';
import { BookingAddressInput, SeenVersion } from './booking.js';
import type { BriefFieldDefinition } from './catalog.js';
import { Id, Rupiah } from './common.js';
import { LocalDate } from './providers.js';

export { QuoteBriefView } from './quote-brief.js';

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
