import { z } from 'zod';
import { Id } from './common.js';
import { LocalDate } from './providers.js';

/** The brief as both sides see it in the booking detail. Provider-written and customer-written text isn't translated. */
export const QuoteBriefView = z.object({
  /** A custom request (no service): the provider sees `projectName`, labelled Custom request. */
  custom: z.boolean(),
  projectName: z.string().nullable(),
  startDate: LocalDate,
  days: z.number().int(),
  budget: z.object({ min: z.number().int().nullable(), max: z.number().int().nullable() }).nullable(),
  answers: z.record(z.string(), z.union([z.number(), z.string()])),
  /** Reference files (open with GET /media/:id). */
  fileIds: z.array(Id),
});
export type QuoteBriefView = z.infer<typeof QuoteBriefView>;
