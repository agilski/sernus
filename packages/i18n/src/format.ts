import type { Locale } from './index.js';

/**
 * Dates and times for every app, matching Figma and the API's notification lines: "Mon 23 Nov",
 * 24-hour "10:30", "Mon 23 Nov, 10:30", "10:30 - 12:30", "December 2026". Instants arrive as UTC
 * ISO strings and show on a named clock (usually the business's time zone: Indonesia has three).
 * Money is `formatRupiah` from `@sernus/ui-tokens` ("Rp 250.000" in every language).
 */

/** The Intl tag for each app locale: English writes the day first (en-GB), as the API does. */
const INTL_TAGS: Record<Locale, string> = { en: 'en-GB' };

export const intlLocale = (locale: Locale): string => INTL_TAGS[locale];

const DAY: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' };
const TIME: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' };

const calendarDate = (value: string): Date => {
  const date = new Date(`${value}T00:00:00.000Z`);
  // Only YYYY-MM-DD survives the round trip (it also catches 2026-02-30, which Date rolls into March).
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new RangeError(`Not a calendar date (YYYY-MM-DD): ${value}`);
  }
  return date;
};

const instant = (iso: string): Date => {
  const date = new Date(iso);
  // A date and a time: a bare "2026-11-23" would otherwise pass as midnight UTC.
  if (!/^\d{4}-\d{2}-\d{2}T/.test(iso) || Number.isNaN(date.getTime())) throw new RangeError(`Not an ISO instant: ${iso}`);
  return date;
};

/** A calendar date (YYYY-MM-DD, e.g. a closed date or a quote's first day) as "Mon 23 Nov". */
export const formatDate = (date: string, locale: Locale): string =>
  new Intl.DateTimeFormat(intlLocale(locale), { ...DAY, timeZone: 'UTC' }).format(calendarDate(date));

/** A month (YYYY-MM, e.g. an admin fee statement) as "December 2026". */
export const formatMonth = (month: string, locale: Locale): string =>
  new Intl.DateTimeFormat(intlLocale(locale), { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(calendarDate(`${month}-01`));

/** An instant as "10:30" on the given clock. */
export const formatTime = (iso: string, locale: Locale, timeZone: string): string =>
  new Intl.DateTimeFormat(intlLocale(locale), { ...TIME, timeZone }).format(instant(iso));

/** An instant as "Mon 23 Nov, 10:30" on the given clock. */
export const formatDateTime = (iso: string, locale: Locale, timeZone: string): string =>
  new Intl.DateTimeFormat(intlLocale(locale), { ...DAY, ...TIME, timeZone }).format(instant(iso));

/** A visit as "10:30 - 12:30" on the given clock (Figma's spaced hyphen). */
export const formatTimeRange = (startIso: string, endIso: string, locale: Locale, timeZone: string): string =>
  `${formatTime(startIso, locale, timeZone)} - ${formatTime(endIso, locale, timeZone)}`;
