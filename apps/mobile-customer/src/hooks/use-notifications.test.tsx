import { mockApi } from '@sernus/api-mocks';
import { act, renderHook, waitFor } from '@testing-library/react-native';

import { notificationKeys } from '@/utils/query-keys';
import { tokens } from '@/utils/session';
import { aNotification } from '@/utils/test-notifications';
import { createTestWrapper, testQueryClient } from '@/utils/test-providers';
import { server } from '@/utils/test-server';

import { useBookingsTabDot, useMarkNotificationsRead, useMarkTabSeen, useNotifications } from './use-notifications';

beforeEach(() => tokens.write({ accessToken: 'a1', refreshToken: 'r1' }));
afterEach(() => tokens.clear());

describe('useNotifications', () => {
  it('lists the lines a page at a time', async () => {
    const asked: Record<string, string>[] = [];
    const [a, b] = [aNotification({ id: '0190a000-0000-7000-8000-0000000000f1' }), aNotification({ id: '0190a000-0000-7000-8000-0000000000f2' })];
    server.use(
      mockApi.get('/notifications', ({ query }) => {
        const q = Object.fromEntries(query);
        asked.push(q);
        return q.cursor ? { items: [b], nextCursor: null } : { items: [a], nextCursor: 'next' };
      }),
    );
    const { result } = await renderHook(() => useNotifications(), { wrapper: createTestWrapper() });
    await waitFor(() => expect(result.current.items.map((n) => n.id)).toEqual([a.id]));
    await act(() => result.current.fetchNextPage());
    await waitFor(() => expect(result.current.items.map((n) => n.id)).toEqual([a.id, b.id]));
    expect(asked).toEqual([{}, { cursor: 'next' }]);
  });
});

describe('useMarkNotificationsRead', () => {
  it('marks the lines read, then refreshes the bell and the list', async () => {
    const qc = testQueryClient();
    qc.setQueryData(notificationKeys.summary, { bellCount: 1, dots: {} });
    let body: unknown = null;
    server.use(
      mockApi.post('/notifications/read', async ({ body: read }) => {
        body = await read();
        return { bellCount: 0, dots: {} };
      }),
      mockApi.get('/notifications/summary', { bellCount: 0, dots: {} }),
    );
    const { result } = await renderHook(() => useMarkNotificationsRead(), { wrapper: createTestWrapper(qc) });
    await act(() => result.current.mutateAsync(['0190a000-0000-7000-8000-0000000000f1']));
    expect(body).toEqual({ ids: ['0190a000-0000-7000-8000-0000000000f1'] });
    expect(qc.getQueryState(notificationKeys.summary)?.isInvalidated).toBe(true);
  });
});

describe('useMarkTabSeen and useBookingsTabDot', () => {
  it('shows the Bookings dot while something new arrived, and clears it once the tab is seen', async () => {
    let seen: string | null = null;
    let dots: Record<string, boolean> = { bookings: true };
    server.use(
      mockApi.get('/notifications/summary', () => ({ bellCount: 1, dots })),
      mockApi.post('/notifications/tabs/{tab}/seen', ({ params }) => {
        seen = params.tab;
        dots = {};
        return { bellCount: 1, dots };
      }),
    );
    const { result } = await renderHook(() => ({ dot: useBookingsTabDot(), seen: useMarkTabSeen() }), { wrapper: createTestWrapper() });
    await waitFor(() => expect(result.current.dot).toBe(true));
    await act(() => result.current.seen.mutateAsync('bookings'));
    expect(seen).toBe('bookings');
    await waitFor(() => expect(result.current.dot).toBe(false));
  });

  it('asks nothing for a guest', async () => {
    await tokens.clear();
    let asked = false;
    server.use(
      mockApi.get('/notifications/summary', () => {
        asked = true;
        return { bellCount: 1, dots: { bookings: true } };
      }),
    );
    const { result } = await renderHook(() => useBookingsTabDot(), { wrapper: createTestWrapper() });
    expect(result.current).toBe(false);
    expect(asked).toBe(false);
  });
});
