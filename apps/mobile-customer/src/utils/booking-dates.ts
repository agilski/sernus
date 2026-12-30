import { intlLocale, type Locale } from '@sernus/i18n';

/** A calendar date (YYYY-MM-DD) as the booking frames write it: "Fri, 14 Nov 2026". */
export const fullDate = (date: string, locale: Locale): string =>
  new Intl.DateTimeFormat(intlLocale(locale), { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`));

/** The date an instant falls on, on the given clock (YYYY-MM-DD). */
export const dateOn = (iso: string, timeZone: string): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));

/** An instant as the timeline writes it: "12 Nov, 19:05" on the given clock. */
export const stepTime = (iso: string, locale: Locale, timeZone: string): string => {
  const parts = new Intl.DateTimeFormat(intlLocale(locale), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone }).formatToParts(new Date(iso));
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? '';
  return `${part('day')} ${part('month')}, ${part('hour')}:${part('minute')}`;
};

/** A list card's date tile (C04): "Nov", "14", "Sat" on the given clock. */
export const dateTile = (iso: string, locale: Locale, timeZone: string): { month: string; day: string; weekday: string } => {
  const part = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale, { timeZone, ...options }).format(new Date(iso));
  return { month: part({ month: 'short' }), day: part({ day: 'numeric' }), weekday: part({ weekday: 'short' }) };
};
