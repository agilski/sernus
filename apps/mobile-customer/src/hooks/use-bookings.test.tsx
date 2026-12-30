import { mockApi } from '@sernus/api-mocks';
import { act, renderHook, waitFor } from '@testing-library/react-native';

import { tokens } from '@/utils/session';
import { aBookingCard, aBookingPage } from '@/utils/test-bookings';
import { createTestWrapper } from '@/utils/test-providers';
import { server } from '@/utils/test-server';

import { useBookingCounts, useBookingList } from './use-bookings';

beforeEach(() => tokens.write({ accessToken: 'a1', refreshToken: 'r1' }));
afterEach(() => tokens.clear());

describe('useBookingList', () => {
  it('asks for the tab and filter, then the next page from nextCursor, without repeats', async () => {
    const asked: Record<string, string>[] = [];
    server.use(
      mockApi.get('/bookings', ({ query }) => {
        const q = Object.fromEntries(query);
        asked.push(q);
        return q.cursor ? aBookingPage([aBookingCard({ id: 'b' })], null) : aBookingPage([aBookingCard({ id: 'a' })], 'next');
      }),
    );

    const { result } = await renderHook(() => useBookingList('past', 'cancelled'), { wrapper: createTestWrapper() });
    await waitFor(() => expect(result.current.items.map((c) => c.id)).toEqual(['a']));
    expect(result.current.hasNextPage).toBe(true);

    await act(() => result.current.fetchNextPage());
    await waitFor(() => expect(result.current.items.map((c) => c.id)).toEqual(['a', 'b']));
    expect(result.current.hasNextPage).toBe(false);
    expect(asked).toEqual([
      { tab: 'past', filter: 'cancelled', limit: '20' },
      { tab: 'past', filter: 'cancelled', limit: '20', cursor: 'next' },
    ]);
  });
});

describe('useBookingCounts', () => {
  it('gives the tab and chip counts', async () => {
    const counts = { active: 2, paymentDue: 1, past: { all: 5, completed: 3, cancelled: 2 } };
    server.use(mockApi.get('/bookings/counts', counts));

    const { result } = await renderHook(() => useBookingCounts(), { wrapper: createTestWrapper() });

    await waitFor(() => expect(result.current.data).toEqual(counts));
  });
});
