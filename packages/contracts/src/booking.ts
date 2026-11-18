import { z } from 'zod';
import { BookingReference, Id, UtcTimestamp } from './common.js';

export const BookingStatus = z.enum([
  'pending',
  'booked',
  'on_the_way',
  'on_progress',
  'finished',
  'completed',
  'cancelled',
]);
export type BookingStatus = z.infer<typeof BookingStatus>;

/**
 * Allowed transitions. The server owns the state machine and also checks
 * actor role and timing rules (2h lock window, 24h auto-cancel); clients use
 * this map only to decide which actions to show.
 */
export const BOOKING_TRANSITIONS: Readonly<Record<BookingStatus, readonly BookingStatus[]>> = {
  pending: ['booked', 'cancelled'],
  booked: ['pending', 'on_the_way', 'cancelled'],
  on_the_way: ['on_progress'],
  on_progress: ['finished'],
  finished: ['completed'],
  completed: [],
  cancelled: [],
};

export const canTransition = (from: BookingStatus, to: BookingStatus): boolean =>
  BOOKING_TRANSITIONS[from].includes(to);

/** My Bookings tabs. */
export const BookingTab = z.enum(['active', 'payment_due', 'past']);
export type BookingTab = z.infer<typeof BookingTab>;

export const AddressInput = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('manual'), line: z.string().min(5), notes: z.string().optional() }),
  z.object({
    mode: z.literal('shared_location'),
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
    line: z.string().optional(),
    notes: z.string().optional(),
  }),
]);

export const CreateBookingRequest = z.object({
  listingId: Id,
  scheduledAt: UtcTimestamp,
  address: AddressInput,
  contactPhone: z.string().min(8),
  photoMediaId: Id.optional(),
  notes: z.string().max(1000).optional(),
});
export type CreateBookingRequest = z.infer<typeof CreateBookingRequest>;

export const CancelBookingRequest = z.object({
  reason: z.string().min(3).max(500),
});

export const RescheduleBookingRequest = z.object({
  scheduledAt: UtcTimestamp,
});

export const BookingSummary = z.object({
  id: Id,
  referenceNo: BookingReference,
  status: BookingStatus,
  scheduledAt: UtcTimestamp,
  providerOrgId: Id,
  listingId: Id,
});
export type BookingSummary = z.infer<typeof BookingSummary>;
