import AsyncStorage from '@react-native-async-storage/async-storage';
import type { paths } from '@sernus/api-client';
import { useAuth } from '@sernus/mobile-core';
import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { useSavedAddresses } from '@/hooks/use-addresses';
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

/** The address the location button picked; only its id is kept on the phone. */
const PICKED_KEY = 'sernus.pickedAddressId';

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
