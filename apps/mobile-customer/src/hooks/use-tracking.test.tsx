import { mockApi } from '@sernus/api-mocks';
import { SocketEvent, type TrackingView } from '@sernus/contracts';
import { act, renderHook, waitFor } from '@testing-library/react-native';

import { tokens } from '@/utils/session';
import { createTestWrapper } from '@/utils/test-providers';
import { fakeRealtime } from '@/utils/test-realtime';
import { server } from '@/utils/test-server';

import { useTracking } from './use-tracking';

const BOOKING = '0190a000-0000-7000-8000-0000000000d1';
const trip: TrackingView = {
  bookingId: BOOKING,
  status: 'active',
  startedAt: '2026-11-14T03:00:00.000Z',
  endedAt: null,
  lastPoint: { lat: -6.25, lng: 106.98, accuracy: 10, recordedAt: '2026-11-14T03:05:00.000Z' },
  distanceMeters: 3_000,
  etaAt: '2026-11-14T03:25:00.000Z',
  stale: false,
  travelledMeters: null,
  arrivedAt: null,
  customerNotThereFrom: null,
  lateAt: '2026-11-14T04:00:00.000Z',
  runningLate: false,
};

beforeEach(() => tokens.write({ accessToken: 'a1', refreshToken: 'r1' }));
afterEach(() => tokens.clear());

describe('useTracking', () => {
  it('loads the trip, follows the booking live, and stops following when the screen goes', async () => {
    server.use(mockApi.get('/bookings/{id}/tracking', trip));
    const { result, unmount } = await renderHook(() => useTracking(BOOKING, { enabled: true }), { wrapper: createTestWrapper() });

    await waitFor(() => expect(result.current.data?.distanceMeters).toBe(3_000));
    expect(fakeRealtime.watchBooking).toHaveBeenCalledWith(BOOKING);

    await act(async () => fakeRealtime.emit(SocketEvent.LocationUpdated, { bookingId: BOOKING, lat: -6.24, lng: 106.99, accuracy: 5, recordedAt: '2026-11-14T03:06:00.000Z', distanceMeters: 2_400, etaAt: '2026-11-14T03:20:00.000Z' }));
    await waitFor(() => expect(result.current.data?.distanceMeters).toBe(2_400));

    await unmount();
    expect(fakeRealtime.unwatchBooking).toHaveBeenCalledWith(BOOKING);
  });

  it('asks nothing and follows nothing while off (not On the way)', async () => {
    const asked = jest.fn();
    server.use(mockApi.get('/bookings/{id}/tracking', () => (asked(), trip)));
    const { result } = await renderHook(() => useTracking(BOOKING, { enabled: false }), { wrapper: createTestWrapper() });

    expect(result.current.fetchStatus).toBe('idle');
    expect(asked).not.toHaveBeenCalled();
    expect(fakeRealtime.watchBooking).not.toHaveBeenCalled();
  });
});
