import AsyncStorage from '@react-native-async-storage/async-storage';
import { Id, ProviderSort, TimeOfDayFilter } from '@sernus/contracts';
import { useSyncExternalStore } from 'react';
import { z } from 'zod';

import { DISTANCE_CHOICES, NO_FILTERS, type ProviderFilters } from './provider-filters';

/** The Providers tab's search text and filters, shared with Search and Home's category tiles. */
export interface ProviderSearchState {
  q: string;
  filters: ProviderFilters;
}

/** Remembered choices: category, cities, time of day, sort and distance. Not the search text, and not the When (dates go stale). */
const KEY = 'sernus.providerFilters';
const Remembered = z.object({
  categoryId: Id.nullable(),
  areaIds: z.array(Id).max(20),
  timeOfDay: TimeOfDayFilter.nullable(),
  sort: ProviderSort.nullable(),
  maxKm: z.union(DISTANCE_CHOICES.map((km) => z.literal(km))).nullable(),
});

const START: ProviderSearchState = { q: '', filters: NO_FILTERS };

let state = START;
let saving: Promise<void> = Promise.resolve();
const listeners = new Set<() => void>();

const set = (next: ProviderSearchState, remember: boolean) => {
  state = next;
  listeners.forEach((l) => l());
  if (remember) {
    const { categoryId, areaIds, timeOfDay, sort, maxKm } = next.filters;
    saving = AsyncStorage.setItem(KEY, JSON.stringify({ categoryId, areaIds, timeOfDay, sort, maxKm })).catch(() => undefined);
  }
};

export const providerSearch = {
  get: () => state,
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  setQuery: (q: string) => set({ ...state, q }, false),
  setFilters: (filters: ProviderFilters) => set({ ...state, filters }, true),
  /** A Home category tile (that category) or See all (Highest rating): no text, no other filters. */
  startFresh: ({ categoryId, sort = null }: { categoryId: string | null; sort?: ProviderSort | null }) => set({ q: '', filters: { ...NO_FILTERS, categoryId, sort } }, true),
  /** Loads the remembered choices once, at start. */
  async restore() {
    try {
      const raw = await AsyncStorage.getItem(KEY);
      const parsed = raw ? Remembered.safeParse(JSON.parse(raw)) : null;
      if (parsed?.success) set({ ...state, filters: { ...NO_FILTERS, ...parsed.data } }, false);
    } catch {
      // A broken value is ignored: the tab starts with no filters.
    }
  },
  /** Signing out: back to the start, and nothing remembered on the phone. */
  async forget() {
    await saving;
    set(START, false);
    await AsyncStorage.removeItem(KEY);
  },
  /** Resolves once the last change is on the phone (for tests). */
  saved: () => saving,
  /** Back to the start, in memory only (for tests). */
  reset: () => set(START, false),
};

/** The Providers tab search, re-rendering on every change. */
export function useProviderSearchState(): ProviderSearchState {
  return useSyncExternalStore(providerSearch.subscribe, providerSearch.get);
}
