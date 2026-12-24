import { z } from 'zod';
import { BookingStatus } from './booking.js';
import { ChatMessage } from './chat.js';
import { Id, UtcTimestamp } from './common.js';
import { NotificationSignalPayload } from './notifications.js';

/**
 * Socket.IO rooms. The server puts a socket in `user:{id}` and `session:{id}` when it connects (and
 * `org:{id}` for the Owner and Admins); `booking:{id}` is joined on request, after an access check.
 */
export const rooms = {
  booking: (id: string) => `booking:${id}` as const,
  user: (id: string) => `user:${id}` as const,
  org: (id: string) => `org:${id}` as const,
  /** One device's login: ending the session drops its sockets. */
  session: (id: string) => `session:${id}` as const,
};

/** Server → client events. */
export const SocketEvent = {
  BookingStatusChanged: 'booking.status_changed',
  MessageSent: 'message.sent',
  LocationUpdated: 'tracking.location_updated',
  TrackingStopped: 'tracking.stopped',
  TrackingRunningLate: 'tracking.running_late',
  NotificationCreated: 'notification.created',
} as const;

/** Client → server commands; each is answered with a `SocketAck`. */
export const SocketCommand = {
  SubscribeBooking: 'booking.subscribe',
  UnsubscribeBooking: 'booking.unsubscribe',
} as const;

export const BookingSubscribeRequest = z.strictObject({ bookingId: Id });
export type BookingSubscribeRequest = z.infer<typeof BookingSubscribeRequest>;

/** The answer to a command: ok, or an error code (NOT_FOUND, VALIDATION_FAILED). */
export const SocketAck = z.union([z.object({ ok: z.literal(true) }), z.object({ ok: z.literal(false), error: z.object({ code: z.string() }) })]);
export type SocketAck = z.infer<typeof SocketAck>;

/**
 * A booking's status change, sent to `booking:{id}` and `org:{id}` and served by the updates feed.
 * `id` is the change's own id (time-ordered): the app keeps the last one it saw to catch up.
 */
export const BookingUpdate = z.object({
  id: Id,
  bookingId: Id,
  /** Null when the booking was just made. */
  from: BookingStatus.nullable(),
  to: BookingStatus,
  at: UtcTimestamp,
});
export type BookingUpdate = z.infer<typeof BookingUpdate>;

/** Most updates on one page of the feed. */
export const BOOKING_UPDATES_MAX = 100;

/**
 * Catching up after a dropped socket: `after` the last update id the app saw (the feed looks a few
 * seconds further back, so an update may come twice: keep each id once), then `cursor` the page's
 * `nextCursor` until it is null.
 */
export const BookingUpdatesQuery = z
  .strictObject({
    after: Id.optional(),
    cursor: z.string().min(1).max(200).optional(),
    limit: z.coerce.number().int().min(1).max(BOOKING_UPDATES_MAX).default(BOOKING_UPDATES_MAX),
  })
  .refine((q) => (q.after === undefined) !== (q.cursor === undefined), { message: 'Give either after or cursor' });
export type BookingUpdatesQuery = z.infer<typeof BookingUpdatesQuery>;

export const BookingUpdatesPage = z.object({ items: z.array(BookingUpdate), nextCursor: z.string().nullable() });
export type BookingUpdatesPage = z.infer<typeof BookingUpdatesPage>;

/** `message.sent` carries a `ChatMessage` (chat.ts), to the customer, the business's Owner and Admins and the operators in the thread. */

/**
 * `tracking.location_updated` to `booking:{id}`: the newest point of the trip, the straight-line
 * distance to the booking's pin and a rough ETA (null until there is a point).
 */
export const LocationUpdatedPayload = z.object({
  bookingId: Id,
  lat: z.number(),
  lng: z.number(),
  accuracy: z.number().nullable(),
  recordedAt: UtcTimestamp,
  distanceMeters: z.number().int(),
  etaAt: UtcTimestamp,
});
export type LocationUpdatedPayload = z.infer<typeof LocationUpdatedPayload>;

/** `tracking.stopped` to `booking:{id}` and the operator: the booking left On the way, so the app stops sending points. */
export const TrackingStoppedPayload = z.object({ bookingId: Id, status: BookingStatus });
export type TrackingStoppedPayload = z.infer<typeof TrackingStoppedPayload>;

/** The trip passed its late time while still On the way (8.3): the customer's Running late banner. */
export const TrackingRunningLatePayload = z.object({ bookingId: Id, lateAt: UtcTimestamp });
export type TrackingRunningLatePayload = z.infer<typeof TrackingRunningLatePayload>;

/** What each server event carries, for typing and checking it in the clients (`@sernus/api-client/realtime`). */
export const SocketEventPayload = {
  [SocketEvent.BookingStatusChanged]: BookingUpdate,
  [SocketEvent.MessageSent]: ChatMessage,
  [SocketEvent.LocationUpdated]: LocationUpdatedPayload,
  [SocketEvent.TrackingStopped]: TrackingStoppedPayload,
  [SocketEvent.TrackingRunningLate]: TrackingRunningLatePayload,
  [SocketEvent.NotificationCreated]: NotificationSignalPayload,
} as const;
export type SocketEventName = (typeof SocketEvent)[keyof typeof SocketEvent];
export type SocketEventPayloads = { [E in SocketEventName]: z.infer<(typeof SocketEventPayload)[E]> };
