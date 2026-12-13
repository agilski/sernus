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

/** Sernus's flat admin fee per booking, in Rupiah (waived during the early launch; snapshotted per booking). */
export const ADMIN_FEE_RUPIAH = 5_000;

const MINUTE_MS = 60_000;

/**
 * Auto-cancel and reminders count back from the booking's start, so nothing is cancelled at the
 * booking time itself and both sides can plan (decided 2026-12-13). A Pending standard booking
 * auto-cancels this long before its start.
 */
export const PENDING_CANCEL_BEFORE_START_MINUTES = 60;
/**
 * The provider is reminded about an unconfirmed standard booking every this many minutes, counting
 * back from its start (2h, 4h, 6h … before), at each time still after it was submitted.
 */
export const PENDING_REMINDER_EVERY_MINUTES = 120;
/** A quote request with no quote sent auto-cancels this long before the start of its first date. */
export const QUOTE_CANCEL_BEFORE_START_MINUTES = 6 * 60;
/** The provider's reminder to send the quote, this long before the start of its first date. */
export const QUOTE_REMINDER_BEFORE_START_MINUTES = 12 * 60;

const before = (startsAt: Date, minutes: number) => new Date(startsAt.getTime() - minutes * MINUTE_MS);
/** The reminder time, or null when the booking came in at or after it (no reminder then). */
const reminder = (submittedAt: Date, startsAt: Date, minutes: number): Date | null => {
  const at = before(startsAt, minutes);
  return submittedAt < at ? at : null;
};

/** When a Pending standard booking auto-cancels. */
export const pendingDeadline = (startsAt: Date): Date => before(startsAt, PENDING_CANCEL_BEFORE_START_MINUTES);
/**
 * When the provider is reminded to confirm it, oldest first: every 2 hours before its start, after
 * it was submitted. Empty if it was submitted 2 hours or less before its start.
 */
export const pendingReminderTimes = (submittedAt: Date, startsAt: Date): Date[] => {
  const times: Date[] = [];
  for (let at = before(startsAt, PENDING_REMINDER_EVERY_MINUTES); submittedAt < at; at = before(at, PENDING_REMINDER_EVERY_MINUTES)) {
    times.unshift(at);
  }
  return times;
};
/** When a quote request with no quote sent auto-cancels (`startsAt`: the start of its first requested date). */
export const quoteDeadline = (startsAt: Date): Date => before(startsAt, QUOTE_CANCEL_BEFORE_START_MINUTES);
/** When the provider is reminded to send the quote; null if the request came in 12 hours or less before. */
export const quoteReminderAt = (submittedAt: Date, startsAt: Date): Date | null => reminder(submittedAt, startsAt, QUOTE_REMINDER_BEFORE_START_MINUTES);

/** A customer can ask to move a booking until this long before its current start (the lock window). */
export const RESCHEDULE_REQUEST_BEFORE_START_MINUTES = 120;
/**
 * The provider can accept a reschedule request until this long before the booking's current start;
 * after that the request expires and the booking keeps its time (decided 2026-12-13).
 */
export const RESCHEDULE_ANSWER_BEFORE_START_MINUTES = 60;
/** The last moment a reschedule can be requested. */
export const rescheduleRequestDeadline = (startsAt: Date): Date => before(startsAt, RESCHEDULE_REQUEST_BEFORE_START_MINUTES);
/** The last moment a waiting reschedule request can be accepted; it expires then. */
export const rescheduleAnswerDeadline = (startsAt: Date): Date => before(startsAt, RESCHEDULE_ANSWER_BEFORE_START_MINUTES);

type TransitionMap = Readonly<Record<BookingStatus, readonly BookingStatus[]>>;

const NONE = [] as const;

/**
 * Allowed transitions per booking type. The server owns the state machine and
 * also checks actor role and timing rules (2h lock window, auto-cancel 1h before the start (standard) or 6h before (quote),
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
