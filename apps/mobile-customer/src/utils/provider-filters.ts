import { BOOKING_HORIZON_DAYS, LocalDate, type ProviderSort, type ProviderWhen, type TimeOfDayFilter } from '@sernus/contracts';

/** The Distance chips (C02 Filter sheet); Any is null. */
export const DISTANCE_CHOICES = [5, 10, 25] as const;
export type DistanceKm = (typeof DISTANCE_CHOICES)[number];

/** What the Providers tab filters by; null means the sheet's Any / All. */
export interface ProviderFilters {
  categoryId: string | null;
  areaIds: string[];
  when: ProviderWhen | null;
  timeOfDay: TimeOfDayFilter | null;
  /** Null: the default sort (Nearest, or Earliest available once a When is picked). */
  sort: ProviderSort | null;
  maxKm: DistanceKm | null;
}

export const NO_FILTERS: ProviderFilters = { categoryId: null, areaIds: [], when: null, timeOfDay: null, sort: null, maxKm: null };

/** Nearest first (A–Z without an address, owner decided 2026-12-26), or the earliest free slot once a When is picked. */
export const sortOf = (filters: ProviderFilters): ProviderSort => filters.sort ?? (filters.when ? 'earliest' : 'relevance');

/** Picking a date selects Earliest available (product.md → Filters). */
export const pickWhen = (filters: ProviderFilters, when: ProviderWhen | null): ProviderFilters => ({
  ...filters,
  when,
  sort: when !== null && LocalDate.safeParse(when).success ? 'earliest' : filters.sort,
});

/** The badge on the Filters button: one for each filter set in the sheet; the sort isn't a filter. */
export const filterCount = (filters: ProviderFilters): number =>
  [filters.categoryId !== null, filters.areaIds.length > 0, filters.when !== null, filters.timeOfDay !== null, filters.maxKm !== null].filter(Boolean).length;

export const toggleArea = (filters: ProviderFilters, areaId: string): ProviderFilters => ({
  ...filters,
  areaIds: filters.areaIds.includes(areaId) ? filters.areaIds.filter((a) => a !== areaId) : [...filters.areaIds, areaId],
});

/** `GET /providers` query for these filters, the search text and the picked address (the page is added per page). */
export const searchQuery = (filters: ProviderFilters, { q, addressId }: { q: string; addressId: string | null }) => {
  const text = q.trim();
  return {
    ...(filters.categoryId && { categoryId: filters.categoryId }),
    ...(filters.areaIds.length > 0 && { areaIds: filters.areaIds.join(',') }),
    ...(filters.when && { when: filters.when }),
    ...(filters.timeOfDay && { timeOfDay: filters.timeOfDay }),
    sort: sortOf(filters),
    // The distance counts from the picked address; the API ignores it without one.
    ...(filters.maxKm && addressId && { maxKm: filters.maxKm }),
    ...(text && { q: text }),
    ...(addressId && { addressId }),
  };
};

/** A day the phone's calendar shows (the date picker's pick) as YYYY-MM-DD. */
export const localDateOf = (day: Date): string =>
  `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;

/** Pick a date: today and the next 29 days, the booking horizon (BOOKING_HORIZON_DAYS). */
export const pickableDates = (now: Date): { min: Date; max: Date } => {
  const min = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return { min, max: new Date(now.getFullYear(), now.getMonth(), now.getDate() + BOOKING_HORIZON_DAYS - 1) };
};
