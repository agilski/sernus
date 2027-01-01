import AsyncStorage from '@react-native-async-storage/async-storage';
import type { paths } from '@sernus/api-client';
import type { ReviewStarsFilter } from '@sernus/contracts';
import { useAuth } from '@sernus/mobile-core';
import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { useSavedAddresses } from '@/hooks/use-addresses';
import { PICKED_ADDRESS_KEY as PICKED_KEY } from '@/utils/account-data';
import { api } from '@/utils/api';
import { unwrap } from '@/utils/api-error';
import { catalogKeys, pickedAddressKeys, providerKeys } from '@/utils/query-keys';

/** `GET /providers` without the page, as `searchQuery` builds it. */
export type SearchParams = Omit<NonNullable<paths['/providers']['get']['parameters']['query']>, 'page'>;

/** Categories and cities change rarely (the API caches them for 5 minutes). */
const CATALOG_STALE_MS = 5 * 60_000;

/** Every category with its rules, in display order (hidden ones too: their providers still need the words). */
export function useCategories() {
  return useQuery({ queryKey: catalogKeys.categories, staleTime: CATALOG_STALE_MS, queryFn: async () => unwrap(await api.GET('/categories')) });
}

/** Cities, live and coming soon, in display order. */
export function useAreas() {
  return useQuery({ queryKey: catalogKeys.areas, staleTime: CATALOG_STALE_MS, queryFn: async () => unwrap(await api.GET('/areas')) });
}

/** C02 Providers results, 20 a page; the next page loads as the list nears its end. Off until `enabled` (the picked address is known). */
export function useProviderSearch(params: SearchParams, { enabled = true }: { enabled?: boolean } = {}) {
  return useInfiniteQuery({
    queryKey: providerKeys.search(params),
    enabled,
    initialPageParam: 1,
    queryFn: async ({ pageParam }) => unwrap(await api.GET('/providers', { params: { query: { ...params, page: pageParam } } })),
    getNextPageParam: (last) => (last.hasMore ? last.page + 1 : undefined),
    placeholderData: keepPreviousData,
  });
}

/** Suggestions while typing (C02 Search); nothing is asked for blank text. */
export function useProviderSuggestions(q: string) {
  const text = q.trim();
  return useQuery({
    queryKey: providerKeys.suggestions(text),
    enabled: text.length > 0,
    placeholderData: keepPreviousData,
    queryFn: async () => unwrap(await api.GET('/providers/suggestions', { params: { query: { q: text } } })),
  });
}

/** The heart: save or unsave a provider, then refresh the lists that show it. */
export function useToggleSaved() {
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: 'always',
    mutationFn: async ({ providerId, saved }: { providerId: string; saved: boolean }) => {
      const params = { params: { path: { id: providerId } } };
      unwrap(saved ? await api.DELETE('/providers/{id}/saved', params) : await api.PUT('/providers/{id}/saved', params));
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: providerKeys.all }),
  });
}

/** C08 Saved providers, newest saved first, as cards measured from the picked address (providers no longer live are left out). */
export function useSavedProviders(addressId: string | null, { enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: providerKeys.saved(addressId),
    enabled,
    queryFn: async () => unwrap(await api.GET('/providers/saved', { params: { query: addressId ? { addressId } : {} } })),
  });
}

/** Select → Remove: unsaves each picked provider; fails if any could not be removed (the rest stay removed). */
export function useRemoveSaved() {
  const queryClient = useQueryClient();
  return useMutation({
    networkMode: 'always',
    mutationFn: async (providerIds: string[]) => {
      const results = await Promise.allSettled(providerIds.map(async (id) => unwrap(await api.DELETE('/providers/{id}/saved', { params: { path: { id } } }))));
      const failed = results.find((r) => r.status === 'rejected');
      if (failed) throw failed.reason;
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: providerKeys.all }),
  });
}

/** C02 provider profile; with the picked address it says how far it is and whether it serves there. Off until `enabled`. */
export function useProviderProfile(id: string, addressId: string | null, { enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: providerKeys.profile(id, addressId),
    enabled,
    queryFn: async () => unwrap(await api.GET('/providers/{id}', { params: { path: { id }, query: addressId ? { addressId } : {} } })),
  });
}

/** Opening hours: seven days from a Monday, with each day's hours and free slots. */
export function useProviderWeek(id: string, from: string, { enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: providerKeys.week(id, from),
    enabled,
    queryFn: async () => unwrap(await api.GET('/providers/{id}/availability', { params: { path: { id }, query: { from, days: 7 } } })),
  });
}

/** What customers say on Home: three real reviews, or none while there are fewer. */
export function useReviewHighlights() {
  return useQuery({ queryKey: providerKeys.highlights, staleTime: CATALOG_STALE_MS, queryFn: async () => unwrap(await api.GET('/reviews/highlights')) });
}

/** Provider Reviews, newest first, 20 a page, with the star filter. */
export function useProviderReviews(id: string, stars: ReviewStarsFilter) {
  return useInfiniteQuery({
    queryKey: providerKeys.reviews(id, stars),
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }) => unwrap(await api.GET('/providers/{id}/reviews', { params: { path: { id }, query: { stars, ...(pageParam && { cursor: pageParam }) } } })),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    placeholderData: keepPreviousData,
  });
}

/**
 * The location button's address (product.md → Location button): the one the customer picked, else
 * the default, else none. Guests have none. Home and Providers share it.
 */
export function usePickedAddress() {
  const { status } = useAuth();
  const queryClient = useQueryClient();
  const addresses = useSavedAddresses();
  const picked = useQuery({ queryKey: pickedAddressKeys.id, staleTime: Infinity, queryFn: async () => (await AsyncStorage.getItem(PICKED_KEY)) ?? null });

  const list = addresses.data ?? [];
  const address = list.find((a) => a.id === picked.data) ?? list.find((a) => a.isDefault) ?? list[0] ?? null;
  const ready = status === 'signedOut' || (addresses.isFetched && picked.isFetched);

  const pick = async (id: string) => {
    await AsyncStorage.setItem(PICKED_KEY, id);
    queryClient.setQueryData(pickedAddressKeys.id, id);
  };

  return { address: status === 'signedIn' ? address : null, addresses: list, ready, pick };
}
