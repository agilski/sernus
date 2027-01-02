import { SocketEvent, type BookingUpdate, type ChatMessage, type LocationUpdatedPayload, type TrackingRunningLatePayload, type TrackingStoppedPayload, type TrackingView } from '@sernus/contracts';
import { createRealtime, type Realtime } from '@sernus/api-client/realtime';
import type { QueryClient } from '@tanstack/react-query';

import { api, apiBaseUrl } from './api';
import { addMessage, type MessagePages } from './chat';
import { bookingKeys, chatKeys, notificationKeys, trackingKeys } from './query-keys';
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
    onResync() {
      reloadBookings();
      void queryClient.invalidateQueries({ queryKey: chatKeys.all });
    },
    /**
     * A new line for the customer: the bell, the tab dots and the list refresh, and so do the booking
     * screens, as some news changes no status (a refund sent, a payment rejected).
     */
    onNotification() {
      reloadBookings();
      void queryClient.invalidateQueries({ queryKey: notificationKeys.summary });
      void queryClient.invalidateQueries({ queryKey: notificationKeys.list });
    },
    /** A message in one of the customer's threads: into the thread if it is loaded; the list and the tab dot refresh. */
    onMessage(message: ChatMessage) {
      queryClient.setQueryData<MessagePages>(chatKeys.messages(message.conversationId), (data) => addMessage(data, message));
      void queryClient.invalidateQueries({ queryKey: chatKeys.list });
      void queryClient.invalidateQueries({ queryKey: chatKeys.unread });
      // Who is in the chat (the header) and the open booking (the strip) change with automatic lines.
      if (message.kind === 'status' || message.kind === 'booking_card') void queryClient.invalidateQueries({ queryKey: chatKeys.thread(message.conversationId) });
    },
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
  realtime.on(SocketEvent.MessageSent, handlers.onMessage);
  realtime.on(SocketEvent.NotificationCreated, handlers.onNotification);
  return realtime;
}
