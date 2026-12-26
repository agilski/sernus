import { mockApi } from '@sernus/api-mocks';
import { renderHook, waitFor } from '@testing-library/react-native';

import { tokens } from '@/utils/session';
import { aBookingCard, aBookingPage } from '@/utils/test-bookings';
import { createTestWrapper } from '@/utils/test-providers';
import { server } from '@/utils/test-server';

import { useActiveBooking, useBellCount } from './use-home';

afterEach(() => tokens.clear());

describe('useActiveBooking', () => {
  it('asks for the first Active booking and gives it', async () => {
    await tokens.write({ accessToken: 'a1', refreshToken: 'r1' });
    const asked = jest.fn();
    server.use(
      mockApi.get('/bookings', ({ query }) => {
        asked(Object.fromEntries(query));
        return aBookingPage([aBookingCard({ service: { id: null, title: 'Wedding' } })], 'next');
      }),
    );

    const { result } = await renderHook(() => useActiveBooking({ enabled: true }), { wrapper: createTestWrapper() });

    await waitFor(() => expect(result.current.data?.service.title).toBe('Wedding'));
    expect(asked).toHaveBeenCalledWith({ tab: 'active', limit: '1' });
  });

  it('gives null when nothing is active', async () => {
    await tokens.write({ accessToken: 'a1', refreshToken: 'r1' });
    server.use(mockApi.get('/bookings', aBookingPage([])));

    const { result } = await renderHook(() => useActiveBooking({ enabled: true }), { wrapper: createTestWrapper() });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toBeNull();
  });

  it('asks nothing while off (a guest)', async () => {
    const asked = jest.fn();
    server.use(mockApi.get('/bookings', () => (asked(), aBookingPage())));

    const { result } = await renderHook(() => useActiveBooking({ enabled: false }), { wrapper: createTestWrapper() });

    expect(result.current.fetchStatus).toBe('idle');
    expect(asked).not.toHaveBeenCalled();
  });
});

describe('useBellCount', () => {
  it('gives the unread count from the summary', async () => {
    await tokens.write({ accessToken: 'a1', refreshToken: 'r1' });
    server.use(mockApi.get('/notifications/summary', { bellCount: 3, dots: {} }));

    const { result } = await renderHook(() => useBellCount({ enabled: true }), { wrapper: createTestWrapper() });

    await waitFor(() => expect(result.current).toBe(3));
  });

  it('gives 0 while off or loading', async () => {
    const { result } = await renderHook(() => useBellCount({ enabled: false }), { wrapper: createTestWrapper() });
    expect(result.current).toBe(0);
  });
});
