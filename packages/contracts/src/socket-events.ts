import { z } from 'zod';
import { BookingStatus } from './booking.js';
import { Id, UtcTimestamp } from './common.js';

/** Socket.IO rooms: booking:{id}, user:{id}, org:{id}. */
export const rooms = {
  booking: (id: string) => `booking:${id}` as const,
  user: (id: string) => `user:${id}` as const,
  org: (id: string) => `org:${id}` as const,
};

export const SocketEvent = {
  BookingStatusChanged: 'booking.status_changed',
  MessageSent: 'message.sent',
  LocationUpdated: 'tracking.location_updated',
  TrackingStopped: 'tracking.stopped',
  NotificationCreated: 'notification.created',
} as const;

export const BookingStatusChangedPayload = z.object({
  bookingId: Id,
  from: BookingStatus,
  to: BookingStatus,
  at: UtcTimestamp,
});

export const MessageSentPayload = z.object({
  id: Id,
  conversationId: Id,
  senderId: Id,
  body: z.string().nullable(),
  attachmentId: Id.nullable(),
  sentAt: UtcTimestamp,
});

export const LocationUpdatedPayload = z.object({
  bookingId: Id,
  lat: z.number(),
  lng: z.number(),
  recordedAt: UtcTimestamp,
});
