import { z } from 'zod';
import { ServiceType } from './catalog.js';
import { BookingReference, Id, UtcTimestamp } from './common.js';

/**
 * Statuses of both booking types, named as in Figma. Standard (Book Now) uses
 * pending … completed; Service by Quote starts with quote_requested, may pass
 * deposit_due, skips on_the_way, and can end in expired. "Payment due" is only
 * a display label for `finished`.
 */
export const BookingStatus = z.enum([
  'quote_requested',
  'quote_sent',
  'deposit_due',
  'pending',
  'booked',
  'on_the_way',
  'on_progress',
  'finished',
  'completed',
  'cancelled',
  'expired',
]);
export type BookingStatus = z.infer<typeof BookingStatus>;

/** A booking's type is the `service_type` of the listing it was made from. */
export const BookingType = ServiceType;
export type BookingType = ServiceType;

type TransitionMap = Readonly<Record<BookingStatus, readonly BookingStatus[]>>;

const NONE = [] as const;

/**
 * Allowed transitions per booking type. The server owns the state machine and
 * also checks actor role and timing rules (2h lock window, 24h auto-cancel,
 * no-show timers); clients use this map only to decide which actions to show.
 *
 * Not status changes, so not in the map: a reschedule request (the booking
 * stays Booked at its time until accepted) and a quote revision (stays Quote sent).
 */
export const BOOKING_TRANSITIONS: Readonly<Record<BookingType, TransitionMap>> = {
  standard: {
    quote_requested: NONE,
    quote_sent: NONE,
    deposit_due: NONE,
    pending: ['booked', 'cancelled'],
    booked: ['on_the_way', 'cancelled'],
    // Cancelled from On the way only through "Customer not there" (no-show).
    on_the_way: ['on_progress', 'cancelled'],
    on_progress: ['finished'],
    finished: ['completed'],
    completed: NONE,
    cancelled: NONE,
    expired: NONE,
  },
  quote: {
    quote_requested: ['quote_sent', 'cancelled'],
    quote_sent: ['deposit_due', 'booked', 'expired', 'cancelled'],
    deposit_due: ['booked', 'cancelled'],
    pending: NONE,
    booked: ['on_progress', 'cancelled'],
    on_the_way: NONE,
    on_progress: ['finished'],
    finished: ['completed'],
    completed: NONE,
    cancelled: NONE,
    expired: NONE,
  },
};

export const canTransition = (type: BookingType, from: BookingStatus, to: BookingStatus): boolean =>
  BOOKING_TRANSITIONS[type][from].includes(to);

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
  type: BookingType,
  status: BookingStatus,
  scheduledAt: UtcTimestamp,
  providerOrgId: Id,
  listingId: Id,
});
export type BookingSummary = z.infer<typeof BookingSummary>;
