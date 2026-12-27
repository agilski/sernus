import { MAX_BOOKING_SERVICES, SLOT_MINUTES, type AvailabilityDay, type PublicListing } from '@sernus/contracts';

/** A service in the visit and how many units of it. */
export interface PickedService {
  serviceId: string;
  quantity: number;
}

export type StandardService = Extract<PublicListing, { serviceType: 'standard' }>;

const standardOf = (services: readonly PublicListing[], id: string): StandardService | undefined =>
  services.find((s): s is StandardService => s.id === id && s.serviceType === 'standard');

const isFullDay = (s: PublicListing) => s.duration.kind === 'full_day';

/** The visit's hours (each service's hours × its units); null when it's a full-day visit. */
export function visitHours(lines: readonly PickedService[], services: readonly PublicListing[]): number | null {
  let hours = 0;
  for (const line of lines) {
    const duration = standardOf(services, line.serviceId)?.duration;
    if (!duration) continue;
    if (duration.kind === 'full_day') return null;
    hours += duration.hours * line.quantity;
  }
  return hours;
}

/** What the visit costs, as the form, summary and confirmation show it (never the admin fee). */
export const bookingTotal = (lines: readonly PickedService[], services: readonly PublicListing[]): number =>
  lines.reduce((sum, line) => sum + (standardOf(services, line.serviceId)?.price ?? 0) * line.quantity, 0);

/** "1 service · 1 hour", "1 service, 2 units · 2 hours": units only once a service has more than one. */
export function visitSummary(lines: readonly PickedService[]): { services: number; units: number | null } {
  const units = lines.reduce((sum, l) => sum + l.quantity, 0);
  return { services: lines.length, units: units > lines.length ? units : null };
}

/**
 * A service row's button: Add, or why not. One visit is all by the hour or all full-day (the API
 * refuses a mix), and holds at most five services.
 */
export function addState(service: PublicListing, lines: readonly PickedService[], services: readonly PublicListing[]): 'add' | 'picked' | 'full' | 'otherKind' {
  if (lines.some((l) => l.serviceId === service.id)) return 'picked';
  const first = lines.map((l) => standardOf(services, l.serviceId)).find(Boolean);
  if (first && isFullDay(first) !== isFullDay(service)) return 'otherKind';
  return lines.length >= MAX_BOOKING_SERVICES ? 'full' : 'add';
}

/** Sets a service's units: 0 takes it out, a new one goes at the end, never past its maximum. */
export function setQuantity(lines: readonly PickedService[], serviceId: string, quantity: number, services: readonly PublicListing[]): PickedService[] {
  const max = standardOf(services, serviceId)?.maxQuantity ?? 1;
  if (quantity <= 0) return lines.filter((l) => l.serviceId !== serviceId);
  const next = Math.min(quantity, max);
  return lines.some((l) => l.serviceId === serviceId) ? lines.map((l) => (l.serviceId === serviceId ? { ...l, quantity: next } : l)) : [...lines, { serviceId, quantity: next }];
}

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const clock = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

/** The day's start times as chips: every hour from opening while an hour still fits before closing (taken ones grey). */
export function startGrid(hours: AvailabilityDay['hours']): string[] {
  if (!hours) return [];
  const times: string[] = [];
  for (let m = minutes(hours.opens); m + SLOT_MINUTES <= minutes(hours.closes); m += SLOT_MINUTES) times.push(clock(m));
  return times;
}

/** A calendar day can be picked when it's open and still has a free start for this visit. */
export const dayOpenFor = (day: AvailabilityDay | undefined): boolean => !!day && !day.closed && day.hours !== null && day.slots.length > 0;

const DAY_MS = 86_400_000;

/** A month (YYYY-MM) in Monday-first weeks of dates, null outside the month. */
export function monthGrid(month: string): (string | null)[][] {
  const first = new Date(`${month}-01T00:00:00Z`);
  const lead = (first.getUTCDay() + 6) % 7;
  const cells: (string | null)[] = Array.from({ length: lead }, () => null);
  for (let d = first.getTime(); new Date(d).getUTCMonth() === first.getUTCMonth(); d += DAY_MS) cells.push(new Date(d).toISOString().slice(0, 10));
  while (cells.length % 7) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, w) => cells.slice(w * 7, w * 7 + 7));
}

/** The months (YYYY-MM) the given dates fall in, in order. */
export const monthsOf = (dates: readonly string[]): string[] => [...new Set(dates.map((d) => d.slice(0, 7)))];
