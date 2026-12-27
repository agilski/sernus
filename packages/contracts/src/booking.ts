import { z } from 'zod';
import { ServiceType } from './catalog.js';
import { BookingReference, Id, UtcTimestamp } from './common.js';
import { LocalDate } from './providers.js';
import { QuoteBriefView } from './quote-brief.js';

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

/** Statuses still going: a customer has at most one booking or quote in these per provider (DS-07). */
export const ONGOING_STATUSES = ['quote_requested', 'quote_sent', 'deposit_due', 'pending', 'booked', 'on_the_way', 'on_progress', 'finished'] as const satisfies readonly BookingStatus[];
export const OngoingStatus = z.enum(ONGOING_STATUSES);
export type OngoingStatus = z.infer<typeof OngoingStatus>;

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
/** A Booked standard booking reminds its customer and the member on the job this long before the start (push, 10.2). */
export const APPOINTMENT_REMINDER_BEFORE_START_MINUTES = 120;
export const appointmentReminderAt = (startsAt: Date): Date => before(startsAt, APPOINTMENT_REMINDER_BEFORE_START_MINUTES);
/** A Booked quote job with nobody in charge reminds the Owner and Admins this many hours before its first day (12.4). */
export const PIC_REMINDER_BEFORE_START_HOURS = [24, 2] as const;
/** The PIC reminders still ahead of `now` (a job booked inside 24 hours gets only the 2-hour one). */
export const picReminderTimes = (startsAt: Date, now: Date): Date[] =>
  PIC_REMINDER_BEFORE_START_HOURS.map((h) => before(startsAt, h * 60)).filter((at) => at > now);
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

/** Most units in one booking (a service's own maximum is 1–50). */
export const MAX_BOOKING_QUANTITY = 50;

/**
 * Where the job is. Either one of the customer's saved addresses, or a new one: the typed address
 * with a pin the customer confirms on the map (decided 2026-12-13), so every booking can be checked
 * against the provider's area and the operator has a destination. `saveAs` also saves it to the
 * customer's addresses ("Save this address for next time") once the booking is made.
 */
export const BookingAddressInput = z.union([
  z.object({ savedAddressId: Id }).strict(),
  z
    .object({
      address: z.string().trim().min(5).max(500),
      /** Floor, unit, landmark: for the operator, not checked. */
      details: z.string().trim().max(200).optional(),
      lat: z.number().min(-90).max(90),
      lng: z.number().min(-180).max(180),
      saveAs: z.object({ label: z.string().trim().min(1).max(50) }).optional(),
    })
    .strict(),
]);
export type BookingAddressInput = z.infer<typeof BookingAddressInput>;

/** Most services in one Book Now booking: done back to back in one visit (decided 2026-12-23). */
export const MAX_BOOKING_SERVICES = 5;

/** One standard service of a Book Now booking and how many units of it. */
export const BookingServiceInput = z.strictObject({
  serviceId: Id,
  quantity: z.number().int().min(1).max(MAX_BOOKING_QUANTITY).default(1),
});
export type BookingServiceInput = z.infer<typeof BookingServiceInput>;

/**
 * Book Now (C03). 1–5 different standard services of one provider, done back to back in one visit:
 * `start` for services by the hour (one of the free slots for `hours` = the sum of quantity × each
 * service's hours); `date` for full-day services (the visit starts at that day's opening time).
 */
export const CreateBookingRequest = z
  .object({
    services: z.array(BookingServiceInput).min(1).max(MAX_BOOKING_SERVICES),
    start: UtcTimestamp.optional(),
    date: LocalDate.optional(),
    address: BookingAddressInput,
    notes: z.string().trim().max(1000).optional(),
    photoMediaId: Id.optional(),
  })
  .refine((b) => (b.start === undefined) !== (b.date === undefined), { message: 'Give a start time, or a date for a full-day service', path: ['start'] })
  .refine((b) => new Set(b.services.map((s) => s.serviceId)).size === b.services.length, { message: 'Add each service once, with its quantity', path: ['services'] });
export type CreateBookingRequest = z.infer<typeof CreateBookingRequest>;

/** Why Book Now was refused (422, `error.code`). */
export const CreateBookingErrorCode = z.enum([
  /** Someone took the time between showing it and Submit: "This time was just taken" (BK-21). */
  'SLOT_TAKEN',
  /** Not a bookable time: closed, off the hourly grid, under 2 hours away, past 30 days, or nobody can cover it. */
  'SLOT_NOT_OFFERED',
  /** `details.bookingId`: this customer already has a service going with this provider. */
  'ONGOING_SERVICE',
  /** The address's city isn't one the provider serves. */
  'OUT_OF_AREA',
  /** A service (`details.serviceId`) is paused, deleted, a quote service or another provider's, or the wrong kind of time was given. */
  'SERVICE_UNAVAILABLE',
  /** More units than a service (`details.serviceId`) allows (`details.max`). */
  'QUANTITY_TOO_HIGH',
  /** The photo isn't one of the customer's own uploaded, ready booking photos. */
  'PHOTO_INVALID',
]);
export type CreateBookingErrorCode = z.infer<typeof CreateBookingErrorCode>;

export const BookingAddress = z.object({
  address: z.string(),
  details: z.string().nullable(),
  lat: z.number(),
  lng: z.number(),
});
export type BookingAddress = z.infer<typeof BookingAddress>;

/**
 * One booked service as both sides see it (layout A: name, "1 × 1 hour", price): a snapshot taken
 * at Submit, so later edits to the service don't change it. `id` null once the service is unknown;
 * `hours` per unit, null for a full-day service.
 */
export const BookedService = z.object({
  id: Id.nullable(),
  title: z.string(),
  quantity: z.number().int(),
  unitPrice: z.number().int(),
  hours: z.number().int().nullable(),
});
export type BookedService = z.infer<typeof BookedService>;

/** A booking as its customer sees it after Submit (the confirmation screen). */
export const CustomerBooking = z.object({
  id: Id,
  referenceNo: BookingReference,
  type: BookingType,
  status: BookingStatus,
  providerOrgId: Id,
  /** The first service (a quote: the requested one; `id` null for a custom request, its title the project name). */
  service: z.object({ id: Id.nullable(), title: z.string() }),
  quantity: z.number().int(),
  unitPrice: z.number().int(),
  /** Book Now: every booked service in order (1–5); a quote: empty (its prices are in the quote). */
  services: z.array(BookedService),
  /** Never includes the admin fee: the form, summary and confirmation don't show it (BK-09). */
  total: z.number().int(),
  startsAt: UtcTimestamp,
  endsAt: UtcTimestamp,
  allDay: z.boolean(),
  address: BookingAddress,
  notes: z.string().nullable(),
  photoMediaId: Id.nullable(),
  submittedAt: UtcTimestamp,
  /** When Pending auto-cancels if the provider hasn't confirmed (1 hour before the start); a quote request, if no quote is sent (6 hours before its first date). */
  confirmBy: UtcTimestamp.nullable(),
  /** With `saveAs`: false when the address couldn't be saved (10 already); the booking is made anyway. */
  addressSaved: z.boolean().nullable(),
  /** A quote request's brief (12.1); null for Book Now. */
  brief: QuoteBriefView.nullable(),
});
export type CustomerBooking = z.infer<typeof CustomerBooking>;

/** The booking's version as the screen showed it: a booking changed since is refused with 409. */
export const SeenVersion = z.number().int().min(0);
/** Cancel and decline reasons: shown to the other side, kept in the history (not in events). */
export const BOOKING_REASON_MAX = 500;
const Reason = z.string().trim().min(1).max(BOOKING_REASON_MAX);

/**
 * Owner or Admin: Pending → Booked with the operator assigned in the same step (no booking is
 * confirmed without an available operator), until 1 hour before the start (`CONFIRM_TOO_LATE` after).
 */
export const ConfirmBookingRequest = z.strictObject({ version: SeenVersion, memberId: Id });
export type ConfirmBookingRequest = z.infer<typeof ConfirmBookingRequest>;

/** Owner or Admin: Pending → Cancelled with a reason the customer sees. */
export const DeclineBookingRequest = z.strictObject({ version: SeenVersion, reason: Reason });
export type DeclineBookingRequest = z.infer<typeof DeclineBookingRequest>;

/** The reasons on the customer's cancel sheet (C03 Booking Actions); the apps translate them. */
export const CustomerCancelReason = z.enum(['changed_plans', 'found_another_provider', 'wrong_details', 'other']);
export type CustomerCancelReason = z.infer<typeof CustomerCancelReason>;

/**
 * Customer: cancel a Pending or Booked booking until 2 hours before the start, picking a reason
 * (an optional note goes with it); the provider sees who, when and why.
 */
export const CustomerCancelRequest = z.strictObject({ version: SeenVersion, reason: CustomerCancelReason, note: Reason.optional() });
export type CustomerCancelRequest = z.infer<typeof CustomerCancelRequest>;

/** Owner or Admin: cancel a Booked booking until 2 hours before the start, with a reason the customer sees. */
export const ProviderCancelRequest = z.strictObject({ version: SeenVersion, reason: Reason });
export type ProviderCancelRequest = z.infer<typeof ProviderCancelRequest>;

/**
 * No-shows (8.3), both standard bookings only: the operator's "Customer not there" from On the way
 * (with a photo, from 30 minutes after arriving, never before the start + 30), and the customer's
 * "Technician didn't come" while still Booked, from 1 hour after the start. Both cancel the booking.
 */
export const NoShowCode = z.enum(['customer_not_there', 'technician_didnt_come']);
export type NoShowCode = z.infer<typeof NoShowCode>;

export const NO_SHOW_WAIT_MINUTES = 30;
export const TECHNICIAN_NO_SHOW_AFTER_MINUTES = 60;

/** When "Customer not there" opens: 30 minutes after the later of arriving and the start. */
export const customerNotThereOpensAt = (arrivedAt: Date, startsAt: Date): Date => new Date(Math.max(arrivedAt.getTime(), startsAt.getTime()) + NO_SHOW_WAIT_MINUTES * 60_000);

/** When "Technician didn't come" opens: 1 hour after the start. */
export const technicianDidntComeOpensAt = (startsAt: Date): Date => new Date(startsAt.getTime() + TECHNICIAN_NO_SHOW_AFTER_MINUTES * 60_000);

/** The member on the job: On the way → Cancelled, with a photo taken at the address (an uploaded `work_evidence` photo). */
export const CustomerNotThereRequest = z.strictObject({ version: SeenVersion, mediaId: Id });
export type CustomerNotThereRequest = z.infer<typeof CustomerNotThereRequest>;

/** The customer: Booked → Cancelled when nobody is On the way 1 hour after the start. */
export const TechnicianDidntComeRequest = z.strictObject({ version: SeenVersion });
export type TechnicianDidntComeRequest = z.infer<typeof TechnicianDidntComeRequest>;

/** `error.code` values from cancel (with REASON_REQUIRED from the domain, which validation already covers). */
export const CancelBookingErrorCode = z.enum([
  /** Within 2 hours of the start, or the job has started: only Chat. */
  'BOOKING_LOCKED',
  /** The provider declines a Pending booking instead (it isn't theirs to cancel yet). */
  'USE_DECLINE',
  /** Not Pending or Booked (`details.status`). */
  'INVALID_TRANSITION',
]);
export type CancelBookingErrorCode = z.infer<typeof CancelBookingErrorCode>;

/** A booking after a status change: the new status and the version to send next. */
export const BookingChange = z.object({
  id: Id,
  status: BookingStatus,
  version: z.number().int(),
  /** The assigned operator's member id (confirm, reassign); null when nobody is (decline). */
  operatorMemberId: Id.nullable(),
});
export type BookingChange = z.infer<typeof BookingChange>;

/**
 * Customer: a new time (6.6). Pending: the booking simply moves to it. Booked: a request the
 * provider answers; the booking keeps its time until accepted. Asked until 2 hours before the
 * start (`rescheduleRequestDeadline`). `start` for a booking by the hour (same length), `date`
 * for a full-day one.
 */
export const RescheduleBookingRequest = z
  .strictObject({ version: SeenVersion, start: UtcTimestamp.optional(), date: LocalDate.optional() })
  .refine((b) => (b.start === undefined) !== (b.date === undefined), { message: 'Give a start time, or a date for a full-day booking', path: ['start'] });
export type RescheduleBookingRequest = z.infer<typeof RescheduleBookingRequest>;

/** Customer: takes back their waiting request (one at a time; they may ask again until 2 hours before). */
export const WithdrawRescheduleRequest = z.strictObject({ version: SeenVersion });
export type WithdrawRescheduleRequest = z.infer<typeof WithdrawRescheduleRequest>;

/** Owner or Admin: declines the request with a reason the customer sees; the original time stays. */
export const DeclineRescheduleRequest = z.strictObject({ version: SeenVersion, reason: Reason });
export type DeclineRescheduleRequest = z.infer<typeof DeclineRescheduleRequest>;

/** Owner or Admin: accepts until 1 hour before the current start, with an operator free at the new time. */
export const AcceptRescheduleRequest = z.strictObject({ version: SeenVersion, memberId: Id });
export type AcceptRescheduleRequest = z.infer<typeof AcceptRescheduleRequest>;

/** A reschedule request's life: answered, taken back, expired unanswered, or closed by a cancel. */
export const RescheduleRequestStatus = z.enum(['pending', 'accepted', 'declined', 'withdrawn', 'expired', 'cancelled']);
export type RescheduleRequestStatus = z.infer<typeof RescheduleRequestStatus>;

export const RescheduleRequestView = z.object({
  id: Id,
  status: RescheduleRequestStatus,
  /** The time asked for. */
  startsAt: UtcTimestamp,
  endsAt: UtcTimestamp,
  allDay: z.boolean(),
  requestedAt: UtcTimestamp,
  /** It expires then (1 hour before the booking's current start) if nobody answered. */
  answerBy: UtcTimestamp,
  decidedAt: UtcTimestamp.nullable(),
  /** The provider's reason when declined. */
  reason: z.string().nullable(),
});
export type RescheduleRequestView = z.infer<typeof RescheduleRequestView>;

/** A booking after a reschedule step: its time and version, and the request (null for a Pending booking's new time). */
export const RescheduleResult = z.object({
  id: Id,
  status: BookingStatus,
  version: z.number().int(),
  startsAt: UtcTimestamp,
  endsAt: UtcTimestamp,
  allDay: z.boolean(),
  reschedule: RescheduleRequestView.nullable(),
});
export type RescheduleResult = z.infer<typeof RescheduleResult>;

/** `error.code` values from reschedule (422), besides REASON_REQUIRED, which validation covers. */
export const RescheduleErrorCode = z.enum([
  /** Within 2 hours of the start, or the job has started. */
  'BOOKING_LOCKED',
  /** Not Pending or Booked (`details.status`). */
  'INVALID_TRANSITION',
  /** A request already waits for an answer (`details.requestId`): withdraw it first. */
  'RESCHEDULE_PENDING',
  /** No request waits for an answer. */
  'NO_RESCHEDULE_REQUEST',
  /** Past its answer time (1 hour before the current start): the original time stays. */
  'RESCHEDULE_EXPIRED',
  /** The booking is already at that time. */
  'SAME_TIME',
  /** Nobody is free then. */
  'SLOT_TAKEN',
  /** Not a bookable time: closed, off the hourly grid, under 2 hours away, past 30 days, or the wrong kind of time. */
  'SLOT_NOT_OFFERED',
]);
export type RescheduleErrorCode = z.infer<typeof RescheduleErrorCode>;
