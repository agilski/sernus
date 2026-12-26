import { localized, type Area, type AvailabilityDay, type Locale, type PublicProviderProfile, type PublicWarranty } from '@sernus/contracts';

/**
 * C02 provider profile footer (product.md → One ongoing service, decisions 2026-12-11):
 * - an ongoing service shows View booking (or View quote) and Chat, whatever else holds;
 * - paused bookings (an unpaid statement) grey Book now with no reason shown;
 * - an address outside its cities blocks Book now ("… doesn't serve your … address"); Ask a question stays.
 */
export type FooterMode = 'ongoing' | 'paused' | 'outOfArea' | 'book';

export function footerMode(profile: Pick<PublicProviderProfile, 'ongoing' | 'acceptingBookings' | 'servesAddress'>): FooterMode {
  if (profile.ongoing) return 'ongoing';
  if (!profile.acceptingBookings) return 'paused';
  if (profile.servesAddress === false) return 'outOfArea';
  return 'book';
}

/** The footer's main button: Book now with any standard service, else Request a quote. */
export const mainAction = (profile: Pick<PublicProviderProfile, 'services'>): 'book' | 'quote' =>
  profile.services.some((s) => s.serviceType === 'standard') ? 'book' : 'quote';

/** The cities it serves, by name, in the catalog's order. */
export const servedCityNames = (areaIds: readonly string[], areas: readonly Area[], locale: Locale): string[] =>
  areas.filter((a) => areaIds.includes(a.id)).map((a) => localized(a.name, locale));

const DAYS_PER_UNIT = { days: 1, months: 30, years: 365 } as const;

/** The longest warranty, for "Up to 1 year · from …"; null without any. */
export function longestWarranty(warranties: readonly PublicWarranty[]): PublicWarranty['length'] | null {
  let best: PublicWarranty['length'] | null = null;
  for (const { length } of warranties) {
    if (!best || length.value * DAYS_PER_UNIT[length.unit] > best.value * DAYS_PER_UNIT[best.unit]) best = length;
  }
  return best;
}

const DAY_MS = 86_400_000;

/** A calendar date (YYYY-MM-DD) moved by whole days. */
export const addDays = (date: string, days: number): string => new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

/** The Monday of the week holding this date (the Opening hours sheet shows Monday to Sunday). */
export function weekStart(date: string): string {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  return addDays(date, -((weekday + 6) % 7));
}

export type ScheduleRow =
  | { date: string; kind: 'open'; opens: string; closes: string; today: boolean }
  | { date: string; kind: 'closed'; reason: string | null; today: boolean }
  | { date: string; kind: 'dayOff'; today: boolean };

/** Opening hours rows: a closed date ("Closed", with its reason), a weekday it doesn't open ("Day off"), else its hours. */
export const scheduleRows = (days: readonly AvailabilityDay[], today: string): ScheduleRow[] =>
  days.map((d) => {
    const base = { date: d.date, today: d.date === today };
    if (d.closed) return { ...base, kind: 'closed', reason: d.closedReason };
    if (!d.hours) return { ...base, kind: 'dayOff' };
    return { ...base, kind: 'open', opens: d.hours.opens, closes: d.hours.closes };
  });

/** How long ago a review was posted, in the largest whole unit (under a day: today). */
export function reviewAge(postedAt: string, now: Date): { unit: 'today' | 'days' | 'weeks' | 'months' | 'years'; count: number } {
  const days = Math.floor((now.getTime() - Date.parse(postedAt)) / DAY_MS);
  if (days < 1) return { unit: 'today', count: 0 };
  if (days < 7) return { unit: 'days', count: days };
  if (days < 30) return { unit: 'weeks', count: Math.floor(days / 7) };
  if (days < 365) return { unit: 'months', count: Math.floor(days / 30) };
  return { unit: 'years', count: Math.floor(days / 365) };
}
