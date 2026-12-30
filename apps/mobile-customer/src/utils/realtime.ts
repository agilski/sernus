import { SocketEvent, type BookingUpdate, type LocationUpdatedPayload, type TrackingRunningLatePayload, type TrackingStoppedPayload, type TrackingView } from '@sernus/contracts';
import { createRealtime, type Realtime } from '@sernus/api-client/realtime';
import type { QueryClient } from '@tanstack/react-query';

import { api, apiBaseUrl } from './api';
import { bookingKeys, trackingKeys } from './query-keys';
import { tokens } from './session';
import { applyLocation } from './tracking';

/** What each live event does to the cached screens: the one place socket events touch query data. */
export function realtimeHandlers(queryClient: QueryClient) {
  const reloadBookings = () => void queryClient.invalidateQueries({ queryKey: bookingKeys.all });
  const reloadTrip = (bookingId: string) => void queryClient.invalidateQueries({ queryKey: trackingKeys.detail(bookingId) });
  return {
    onBookingUpdate(update: BookingUpdate) {
      reloadBookings();
      reloadTrip(update.bookingId);
    },
    onResync: reloadBookings,
    onLocation(point: LocationUpdatedPayload) {
      queryClient.setQueryData<TrackingView>(trackingKeys.detail(point.bookingId), (view) => applyLocation(view, point));
    },
    onRunningLate(payload: TrackingRunningLatePayload) {
      reloadTrip(payload.bookingId);
    },
    onStopped(payload: TrackingStoppedPayload) {
      reloadBookings();
      reloadTrip(payload.bookingId);
    },
  };
}

/** The customer app's socket (architecture → Real-time), wired to its tokens, the updates feed and the cache. */
export function createAppRealtime(queryClient: QueryClient): Realtime {
  const handlers = realtimeHandlers(queryClient);
  const realtime = createRealtime({
    url: apiBaseUrl,
    getAccessToken: async () => (await tokens.read())?.accessToken,
    fetchUpdates: (query) => api.GET('/bookings/updates', { params: { query } }),
    onBookingUpdate: handlers.onBookingUpdate,
    onResync: handlers.onResync,
    onUnauthenticated: () => api.refreshSession(),
  });
  realtime.on(SocketEvent.LocationUpdated, handlers.onLocation);
  realtime.on(SocketEvent.TrackingRunningLate, handlers.onRunningLate);
  realtime.on(SocketEvent.TrackingStopped, handlers.onStopped);
  return realtime;
}
