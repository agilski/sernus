import { z } from 'zod';
import { Id, UtcTimestamp } from './common.js';
import { MAX_LISTINGS } from './listings.js';
import { LocalDate } from './providers.js';

/**
 * Provider warranties (roadmap 11.2, decided 2026-12-28): promises a provider writes itself
 * ("1-year freon warranty"), each covering some of its services. Customers see them on the profile
 * and on the final invoice once it is sent; each invoice keeps a copy as they were when it was
 * sent. Provider-written, not translated.
 */
export const WARRANTY_TITLE_MAX = 60;
export const WARRANTY_COVERED_MAX = 120;
/** Warranties per provider. */
export const MAX_WARRANTIES = 20;

export const WarrantyLengthUnit = z.enum(['days', 'months', 'years']);
export type WarrantyLengthUnit = z.infer<typeof WarrantyLengthUnit>;

/** Up to 10 years in any unit. */
const MOST: Record<WarrantyLengthUnit, number> = { days: 3650, months: 120, years: 10 };

/** How long it runs, from the day the job is marked Finished (in the provider's time zone). */
export const WarrantyLength = z
  .object({ value: z.number().int().min(1), unit: WarrantyLengthUnit })
  .refine((l) => l.value <= MOST[l.unit], { message: 'At most 10 years', path: ['value'] });
export type WarrantyLength = z.infer<typeof WarrantyLength>;

const text = (max: number) => z.string().trim().min(1).max(max);

/** Settings → Warranty: add one (the Owner or an Admin). Repeated services count once. */
export const WarrantyRequest = z.strictObject({
  title: text(WARRANTY_TITLE_MAX),
  covered: text(WARRANTY_COVERED_MAX),
  length: WarrantyLength,
  serviceIds: z
    .array(Id)
    .min(1)
    .max(MAX_LISTINGS)
    .transform((ids) => [...new Set(ids)]),
});
export type WarrantyRequest = z.infer<typeof WarrantyRequest>;

/** Edit one: the whole warranty again, with the version the screen saw. */
export const EditWarrantyRequest = WarrantyRequest.extend({ version: z.number().int().min(1) });
export type EditWarrantyRequest = z.infer<typeof EditWarrantyRequest>;

const ServiceRef = z.object({ id: Id, title: z.string() });

/** As the team sees it: the services it covers (paused ones too; deleted ones drop off). */
export const ProviderWarranty = z.object({
  id: Id,
  title: z.string(),
  covered: z.string(),
  length: WarrantyLength,
  services: z.array(ServiceRef),
  version: z.number().int(),
  updatedAt: UtcTimestamp,
});
export type ProviderWarranty = z.infer<typeof ProviderWarranty>;

/** C02 profile: a warranty with the active services it covers (one covering none is left out). */
export const PublicWarranty = z.object({
  id: Id,
  title: z.string(),
  covered: z.string(),
  length: WarrantyLength,
  services: z.array(ServiceRef),
});
export type PublicWarranty = z.infer<typeof PublicWarranty>;

/** On the sent final invoice: the copy kept when it was sent ("For AC cleaning · until 14 Dec 2027"). */
export const InvoiceWarranty = z.object({
  title: z.string(),
  covered: z.string(),
  length: WarrantyLength,
  /** The booked service it covers, as the booking named it. */
  serviceTitle: z.string(),
  /** Its last day: the day the job was marked Finished plus the length. */
  endsOn: LocalDate,
});
export type InvoiceWarranty = z.infer<typeof InvoiceWarranty>;

const daysIn = (year: number, month0: number) => new Date(Date.UTC(year, month0 + 1, 0)).getUTCDate();

/** The day `length` after `finishedOn` (YYYY-MM-DD); a month or year landing past a month's end keeps to its last day. */
export const warrantyEndsOn = (finishedOn: string, length: WarrantyLength): string => {
  const [y, m, d] = finishedOn.split('-').map(Number) as [number, number, number];
  if (length.unit === 'days') return new Date(Date.UTC(y, m - 1, d + length.value)).toISOString().slice(0, 10);
  const months = length.unit === 'months' ? length.value : length.value * 12;
  const total = m - 1 + months;
  const year = y + Math.floor(total / 12);
  const month0 = total % 12;
  return new Date(Date.UTC(year, month0, Math.min(d, daysIn(year, month0)))).toISOString().slice(0, 10);
};
