import { intlLocale, type Locale } from '@sernus/i18n';

/** A calendar date (YYYY-MM-DD) as the booking frames write it: "Fri, 14 Nov 2026". */
export const fullDate = (date: string, locale: Locale): string =>
  new Intl.DateTimeFormat(intlLocale(locale), { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`));

/** The date an instant falls on, on the given clock (YYYY-MM-DD). */
export const dateOn = (iso: string, timeZone: string): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
