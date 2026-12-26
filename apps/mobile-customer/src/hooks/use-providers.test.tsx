import AsyncStorage from '@react-native-async-storage/async-storage';
import { mockApi } from '@sernus/api-mocks';
import { act, renderHook, waitFor } from '@testing-library/react-native';

import { tokens } from '@/utils/session';
import { anAddress } from '@/utils/test-address';
import { aCard, aResult } from '@/utils/test-catalog';
import { createTestWrapper } from '@/utils/test-providers';
import { server } from '@/utils/test-server';

import { usePickedAddress, useProviderSearch, useProviderSuggestions, useToggleSaved } from './use-providers';

afterEach(async () => {
  await tokens.clear();
  await AsyncStorage.clear();
});

describe('useProviderSearch', () => {
  it('asks for each next page while there are more', async () => {
    const pages: (string | null)[] = [];
    server.use(
      mockApi.get('/providers', ({ query }) => {
        pages.push(query.get('page'));
        return query.get('page') === '1' ? aResult([aCard({ name: 'One' })], { hasMore: true, total: 2 }) : aResult([aCard({ id: '0190a000-0000-7000-8000-0000000000b2', name: 'Two' })], { page: 2, total: 2 });
      }),
    );

    const { result } = await renderHook(() => useProviderSearch({ sort: 'relevance', q: 'AC' }), { wrapper: createTestWrapper() });
    await waitFor(() => expect(result.current.data?.pages).toHaveLength(1));
    await act(() => result.current.fetchNextPage());

    await waitFor(() => expect(result.current.data?.pages.flatMap((p) => p.items.map((c) => c.name))).toEqual(['One', 'Two']));
    expect(pages).toEqual(['1', '2']);
    expect(result.current.hasNextPage).toBe(false);
  });
});

describe('useProviderSuggestions', () => {
  it('asks only once there is text', async () => {
    const asked = jest.fn();
    server.use(
      mockApi.get('/providers/suggestions', ({ query }) => {
        asked(query.get('q'));
        return { categoryIds: [], services: ['AC service'], providers: [] };
      }),
    );

    const { result, rerender } = await renderHook(({ q }: { q: string }) => useProviderSuggestions(q), { wrapper: createTestWrapper(), initialProps: { q: '  ' } });
    expect(result.current.fetchStatus).toBe('idle');
    await rerender({ q: 'AC ' });

    await waitFor(() => expect(result.current.data?.services).toEqual(['AC service']));
    expect(asked).toHaveBeenCalledWith('AC');
  });
});

describe('useToggleSaved', () => {
  it('saves an unsaved provider and unsaves a saved one', async () => {
    await tokens.write({ accessToken: 'a1', refreshToken: 'r1' });
    const calls: string[] = [];
    server.use(
      mockApi.put('/providers/{id}/saved', ({ params }) => {
        calls.push(`save ${params.id}`);
        return undefined;
      }),
      mockApi.delete('/providers/{id}/saved', ({ params }) => {
        calls.push(`unsave ${params.id}`);
        return undefined;
      }),
    );

    const { result } = await renderHook(() => useToggleSaved(), { wrapper: createTestWrapper() });
    await act(() => result.current.mutateAsync({ providerId: 'p1', saved: false }));
    await act(() => result.current.mutateAsync({ providerId: 'p1', saved: true }));

    expect(calls).toEqual(['save p1', 'unsave p1']);
  });
});

describe('usePickedAddress', () => {
  const home = anAddress();
  const office = anAddress({ id: '0190a000-0000-7000-8000-0000000000a2', label: 'Office', isDefault: false });

  it('starts at the default address, and keeps the one the customer picks', async () => {
    await tokens.write({ accessToken: 'a1', refreshToken: 'r1' });
    server.use(mockApi.get('/user/addresses', [home, office]));

    const first = await renderHook(() => usePickedAddress(), { wrapper: createTestWrapper() });
    await waitFor(() => expect(first.result.current.address?.label).toBe('Home'));
    await act(() => first.result.current.pick(office.id));
    await waitFor(() => expect(first.result.current.address?.label).toBe('Office'));

    // Next time the app opens.
    const again = await renderHook(() => usePickedAddress(), { wrapper: createTestWrapper() });
    await waitFor(() => expect(again.result.current.address?.label).toBe('Office'));
  });

  it('falls back to the default when the picked address was deleted', async () => {
    await tokens.write({ accessToken: 'a1', refreshToken: 'r1' });
    await AsyncStorage.setItem('sernus.pickedAddressId', 'gone');
    server.use(mockApi.get('/user/addresses', [office, home]));

    const { result } = await renderHook(() => usePickedAddress(), { wrapper: createTestWrapper() });
    await waitFor(() => expect(result.current.address?.label).toBe('Home'));
  });

  it('has no address for a guest', async () => {
    const { result } = await renderHook(() => usePickedAddress(), { wrapper: createTestWrapper() });
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.address).toBeNull();
  });
});
