import { QUOTE_CANCEL_BEFORE_START_MINUTES, QUOTE_HORIZON_DAYS, type BriefFieldDefinition } from '@sernus/contracts';
import { intlLocale, type Locale } from '@sernus/i18n';
import { formatRupiah } from '@sernus/ui-tokens';

import { dateOn } from './booking-dates';

const DAY_MS = 86_400_000;

/** A calendar date (YYYY-MM-DD) moved by whole days. */
export const addDays = (date: string, days: number): string => new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

/**
 * The start dates a quote request may ask for, on the provider's clock, as the API checks them: the
 * first day (from its 00:00) more than 6 hours away, not sooner than the service's days of notice,
 * and at most 180 days after today.
 */
export function quoteDateRange(now: number, timeZone: string, noticeDays: number): { today: string; earliest: string; latest: string } {
  const today = dateOn(new Date(now).toISOString(), timeZone);
  const afterCutoff = addDays(dateOn(new Date(now + QUOTE_CANCEL_BEFORE_START_MINUTES * 60_000).toISOString(), timeZone), 1);
  const notice = addDays(today, noticeDays);
  return { today, earliest: notice > afterCutoff ? notice : afterCutoff, latest: addDays(today, QUOTE_HORIZON_DAYS) };
}

const part = (date: string, locale: Locale, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(intlLocale(locale), { ...options, timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`));

/** The request's days as the detail writes them: "Sat 6 - Sun 7 Dec 2026" (the year and month once when shared). */
export function quoteDates(startDate: string, days: number, locale: Locale): string {
  const end = addDays(startDate, days - 1);
  const full = (d: string) => part(d, locale, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).replace(',', '');
  if (days <= 1) return full(startDate);
  if (startDate.slice(0, 4) !== end.slice(0, 4)) return `${full(startDate)} - ${full(end)}`;
  const first = startDate.slice(0, 7) === end.slice(0, 7) ? part(startDate, locale, { weekday: 'short', day: 'numeric' }) : part(startDate, locale, { weekday: 'short', day: 'numeric', month: 'short' });
  return `${first.replace(',', '')} - ${full(end)}`;
}

/** The budget as the detail writes it: "Rp 40.000.000 - 60.000.000", or only one end in the words given ("From Rp …", "Up to Rp …"). */
export function budgetText(budget: { min: number | null; max: number | null }, words: { from: (amount: string) => string; upTo: (amount: string) => string }): string {
  if (budget.min !== null && budget.max !== null) return `${formatRupiah(budget.min)} - ${formatRupiah(budget.max).replace(/^Rp\s/, '')}`;
  if (budget.min !== null) return words.from(formatRupiah(budget.min));
  return words.upTo(formatRupiah(budget.max ?? 0));
}

/** The digits typed into an amount field, as whole Rupiah; null when there are none. */
export const digitsOf = (text: string): number | null => {
  const digits = text.replace(/\D/g, '');
  return digits ? Number(digits) : null;
};

/** The typed brief answers as the API takes them: numbers for number questions, text trimmed, blanks left out. */
export function briefAnswersOf(fields: readonly BriefFieldDefinition[], typed: Readonly<Record<string, string>>): Record<string, number | string> {
  const out: Record<string, number | string> = {};
  for (const field of fields) {
    const value = (typed[field.key] ?? '').trim();
    if (!value) continue;
    out[field.key] = field.type === 'number' ? Number(value.replace(/\D/g, '')) : value;
  }
  return out;
}
