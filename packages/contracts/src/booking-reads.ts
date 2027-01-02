import { z } from 'zod';
import { BookedService, BookingAddress, BookingStatus, BookingTab, BookingType, CustomerCancelReason, RescheduleRequestStatus, RescheduleRequestView } from './booking.js';
import { BookingReference, Id, UtcTimestamp } from './common.js';
import { BookingCardReview } from './review.js';
import { ProviderMemberRole } from './roles.js';
import { DepositView, QuoteBriefView, QuoteView } from './quote-brief.js';

/** Page sizes for booking lists. */
export const BOOKING_PAGE_DEFAULT = 20;
export const BOOKING_PAGE_MAX = 50;
const Limit = z.coerce.number().int().min(1).max(BOOKING_PAGE_MAX).default(BOOKING_PAGE_DEFAULT);
/** Opaque: the `nextCursor` of the page before. */
const Cursor = z.string().min(1).max(200);

/** How a booking ended up Cancelled. */
/**
 * `provider_suspended`: Sernus suspended the business, so its unconfirmed bookings were cancelled (13.3).
 * `customer_banned`: Sernus banned the customer, so their unconfirmed bookings were cancelled (13.3).
 */
export const BookingCancellation = z.enum(['declined', 'by_customer', 'by_provider', 'auto_cancelled', 'customer_not_there', 'technician_didnt_come', 'provider_suspended', 'customer_banned']);
export type BookingCancellation = z.infer<typeof BookingCancellation>;

/** The waiting reschedule request on a card ("Reschedule requested"). */
export const WaitingReschedule = z.object({ status: z.literal(RescheduleRequestStatus.enum.pending), startsAt: UtcTimestamp, endsAt: UtcTimestamp, allDay: z.boolean(), answerBy: UtcTimestamp });
export type WaitingReschedule = z.infer<typeof WaitingReschedule>;

/** Who did a step: a person by name (null for a deleted account) and, for staff, their role; Sernus itself is `system`. */
export const StepActor = z.object({ kind: z.enum(['customer', 'member', 'system']), name: z.string().nullable(), role: ProviderMemberRole.nullable() });
export type StepActor = z.infer<typeof StepActor>;

/** One step of "Step N of 6": when it happened and who did it (null while still ahead). */
export const TimelineStep = z.object({ status: BookingStatus, at: UtcTimestamp.nullable(), by: StepActor.nullable() });
export type TimelineStep = z.infer<typeof TimelineStep>;

/** Who cancelled, when and why: the customer's picked reason and note, or the provider's words. */
export const CancellationView = z.object({
  kind: BookingCancellation,
  at: UtcTimestamp,
  by: StepActor,
  reasonCode: CustomerCancelReason.nullable(),
  reason: z.string().nullable(),
  /** The "Customer not there" photo (open it with GET /media/:id); null for every other kind. */
  photoMediaId: Id.nullable(),
});
export type CancellationView = z.infer<typeof CancellationView>;

const card = {
  id: Id,
  type: BookingType,
  status: BookingStatus,
  /** The first service, for a list's "AC cleaning + 1 more" (`id` null for a custom quote request: its title is the project name). */
  service: z.object({ id: Id.nullable(), title: z.string() }),
  /** The first service's units. */
  quantity: z.number().int(),
  /** Book Now: every booked service in order (1–5); a quote: empty (its prices are in the quote). */
  services: z.array(BookedService),
  startsAt: UtcTimestamp,
  endsAt: UtcTimestamp,
  allDay: z.boolean(),
  /** Never includes the admin fee. 0 while a quote request waits for its quote (the app shows "Price on quote"). */
  total: z.number().int(),
  /** Pending, or a quote request: when it auto-cancels if not answered. */
  confirmBy: UtcTimestamp.nullable(),
  reschedule: WaitingReschedule.nullable(),
  cancellation: BookingCancellation.nullable(),
};

/**
 * My Bookings (C04). Active: Pending to On progress, soonest first. Payment due: Finished, soonest
 * first. Past: Completed and Cancelled, newest first (the app groups them by month), filtered.
 */
export const CustomerBookingsQuery = z.strictObject({
  tab: BookingTab,
  filter: z.enum(['all', 'completed', 'cancelled']).default('all'),
  limit: Limit,
  cursor: Cursor.optional(),
});
export type CustomerBookingsQuery = z.infer<typeof CustomerBookingsQuery>;

/** A My Bookings card (option B): no type tag and no reference; the app writes the status line from these. */
export const CustomerBookingCard = z.object({
  ...card,
  provider: z.object({ orgId: Id, name: z.string().nullable() }),
  /** Completed only (else null): the stars given, or until when Leave a review shows (11.1). */
  review: BookingCardReview.nullable(),
});
export type CustomerBookingCard = z.infer<typeof CustomerBookingCard>;

export const CustomerBookingPage = z.object({ items: z.array(CustomerBookingCard), nextCursor: z.string().nullable() });
export type CustomerBookingPage = z.infer<typeof CustomerBookingPage>;

const Count = z.number().int().min(0);
/** My Bookings counts (C04): each tab, and Past by filter for its chips; the Payment due dot shows while `paymentDue` > 0. */
export const CustomerBookingCounts = z.object({ active: Count, paymentDue: Count, past: z.object({ all: Count, completed: Count, cancelled: Count }) });
export type CustomerBookingCounts = z.infer<typeof CustomerBookingCounts>;

const detail = {
  referenceNo: BookingReference,
  version: z.number().int(),
  unitPrice: z.number().int(),
  address: BookingAddress,
  notes: z.string().nullable(),
  photoMediaId: Id.nullable(),
  submittedAt: UtcTimestamp,
  /** "Step N of 6" (1 Pending … 6 Completed), a quote's "Step N of 7" (1 Requested … 7 Completed); null once Cancelled or Expired. */
  step: z.number().int().min(1).max(7).nullable(),
  timeline: z.array(TimelineStep),
  /** The latest request: waiting, or the last answer (declined, expired …) for its banner. */
  reschedule: RescheduleRequestView.nullable(),
  cancellation: CancellationView.nullable(),
  /** A quote's brief (12.1); null for Book Now. */
  brief: QuoteBriefView.nullable(),
  /** The latest sent quote (12.2); null until one is sent. */
  quote: QuoteView.nullable(),
  /** The accepted quote's deposit (12.3); null without one or before accepting. */
  deposit: DepositView.nullable(),
};

/** The customer's booking detail (C03): every action happens here; never the admin fee. */
export const CustomerBookingDetail = z.object({
  ...CustomerBookingCard.shape,
  ...detail,
  /** Who does the job, once Booked. */
  operator: z.object({ name: z.string().nullable() }).nullable(),
});
export type CustomerBookingDetail = z.infer<typeof CustomerBookingDetail>;

/**
 * The provider's booking inbox (P01, Owner and Admins). New: Pending, and Booked with a reschedule
 * request waiting (both need an answer). Scheduled: Booked. Active: On the way, On progress.
 * Payment: Finished. Past: Completed and Cancelled, newest first. Others soonest first.
 */
export const ProviderInboxTab = z.enum(['new', 'scheduled', 'active', 'payment', 'past']);
export type ProviderInboxTab = z.infer<typeof ProviderInboxTab>;

export const ProviderBookingsQuery = z.strictObject({ tab: ProviderInboxTab, limit: Limit, cursor: Cursor.optional() });
export type ProviderBookingsQuery = z.infer<typeof ProviderBookingsQuery>;

export const ProviderBookingCard = z.object({
  ...card,
  referenceNo: BookingReference,
  customer: z.object({ name: z.string().nullable() }),
  operator: z.object({ memberId: Id, name: z.string().nullable() }).nullable(),
});
export type ProviderBookingCard = z.infer<typeof ProviderBookingCard>;

export const ProviderBookingPage = z.object({ items: z.array(ProviderBookingCard), nextCursor: z.string().nullable() });
export type ProviderBookingPage = z.infer<typeof ProviderBookingPage>;

/** The provider's booking detail: who, when, why for every step, and the admin fee snapshot. */
export const ProviderBookingDetail = z.object({
  ...ProviderBookingCard.shape,
  ...detail,
  adminFee: z.number().int(),
  adminFeeWaived: z.boolean(),
});
export type ProviderBookingDetail = z.infer<typeof ProviderBookingDetail>;

/**
 * My jobs (P02): the member's own jobs. Today: On the way and On progress, and Booked on the
 * business's today (or earlier). Upcoming: Booked after today. Done: the last 30 days' Finished,
 * Completed and Cancelled, newest first, with how each ended. The app groups by day.
 */
export const OperatorJobsQuery = z.strictObject({ tab: z.enum(['today', 'upcoming', 'done']) });
export type OperatorJobsQuery = z.infer<typeof OperatorJobsQuery>;

/** How a Done job ended; how it was paid (cash, transfer) joins with billing (Phase 9). */
export const JobEnding = z.enum(['waiting_for_payment', 'completed', 'cancelled_by_customer', 'cancelled_by_provider', 'auto_cancelled', 'customer_not_there', 'technician_didnt_come']);
export type JobEnding = z.infer<typeof JobEnding>;

export const OperatorJobCard = z.object({
  id: Id,
  referenceNo: BookingReference,
  status: BookingStatus,
  customer: z.object({ name: z.string().nullable() }),
  service: z.object({ id: Id.nullable(), title: z.string() }),
  quantity: z.number().int(),
  /** Every booked service, without prices: operators see none (P02). */
  services: z.array(BookedService.omit({ unitPrice: true })),
  startsAt: UtcTimestamp,
  endsAt: UtcTimestamp,
  allDay: z.boolean(),
  address: BookingAddress,
  ending: JobEnding.nullable(),
});
export type OperatorJobCard = z.infer<typeof OperatorJobCard>;
