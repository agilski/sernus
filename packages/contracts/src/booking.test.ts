import { describe, expect, it } from 'vitest';
import { BookingReference } from './common.js';
import {
  CreateBookingRequest,
  MAX_BOOKING_SERVICES,
  BOOKING_TRANSITIONS,
  BookingStatus,
  PENDING_CANCEL_BEFORE_START_MINUTES,
    QUOTE_CANCEL_BEFORE_START_MINUTES,
  QUOTE_REMINDER_BEFORE_START_MINUTES,
  canTransition,
  pendingDeadline,
  pendingReminderTimes,
  appointmentReminderAt,
  picReminderTimes,
  APPOINTMENT_REMINDER_BEFORE_START_MINUTES,
  rescheduleRequestDeadline,
  rescheduleAnswerDeadline,
  RESCHEDULE_REQUEST_BEFORE_START_MINUTES,
  RESCHEDULE_ANSWER_BEFORE_START_MINUTES,
  PENDING_REMINDER_EVERY_MINUTES,
  quoteDeadline,
  quoteReminderAt,
  BookingChange,
  ConfirmBookingRequest,
  DeclineBookingRequest,
  CustomerCancelRequest,
  ProviderCancelRequest,
  CancelBookingErrorCode,
  RescheduleBookingRequest,
  WithdrawRescheduleRequest,
  DeclineRescheduleRequest,
  AcceptRescheduleRequest,
  RescheduleRequestStatus,
  RescheduleRequestView,
  RescheduleResult,
  RescheduleErrorCode,
} from './booking.js';

describe('BookingStatus', () => {
  it('has the standard statuses plus the quote-only statuses', () => {
    expect(BookingStatus.options).toEqual([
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
  });
});

describe('standard booking transitions', () => {
  const can = (from: BookingStatus, to: BookingStatus) => canTransition('standard', from, to);

  it('follows Pending → Booked → On the way → On progress → Finished → Completed', () => {
    expect(can('pending', 'booked')).toBe(true);
    expect(can('booked', 'on_the_way')).toBe(true);
    expect(can('on_the_way', 'on_progress')).toBe(true);
    expect(can('on_progress', 'finished')).toBe(true);
    expect(can('finished', 'completed')).toBe(true);
  });

  it('cancels from Pending and Booked', () => {
    expect(can('pending', 'cancelled')).toBe(true);
    expect(can('booked', 'cancelled')).toBe(true);
  });

  it('cancels from On the way only for the "Customer not there" no-show', () => {
    expect(can('on_the_way', 'cancelled')).toBe(true);
  });

  it('never cancels once the job has started', () => {
    expect(can('on_progress', 'cancelled')).toBe(false);
    expect(can('finished', 'cancelled')).toBe(false);
  });

  it('keeps a rescheduled booking Booked instead of sending it back to Pending', () => {
    expect(can('booked', 'pending')).toBe(false);
  });

  it('never uses quote statuses', () => {
    expect(can('pending', 'quote_sent')).toBe(false);
    expect(BOOKING_TRANSITIONS.standard.quote_requested).toEqual([]);
  });

  it('ends at Completed and Cancelled', () => {
    expect(BOOKING_TRANSITIONS.standard.completed).toEqual([]);
    expect(BOOKING_TRANSITIONS.standard.cancelled).toEqual([]);
  });
});

describe('quote booking transitions', () => {
  const can = (from: BookingStatus, to: BookingStatus) => canTransition('quote', from, to);

  it('follows Quote requested → Quote sent → Deposit due → Booked → On progress → Finished → Completed', () => {
    expect(can('quote_requested', 'quote_sent')).toBe(true);
    expect(can('quote_sent', 'deposit_due')).toBe(true);
    expect(can('deposit_due', 'booked')).toBe(true);
    expect(can('booked', 'on_progress')).toBe(true);
    expect(can('on_progress', 'finished')).toBe(true);
    expect(can('finished', 'completed')).toBe(true);
  });

  it('goes straight to Booked when the quote has no deposit', () => {
    expect(can('quote_sent', 'booked')).toBe(true);
  });

  it('skips On the way and live tracking', () => {
    expect(can('booked', 'on_the_way')).toBe(false);
  });

  it('expires an unanswered quote', () => {
    expect(can('quote_sent', 'expired')).toBe(true);
    expect(BOOKING_TRANSITIONS.quote.expired).toEqual([]);
  });

  it('cancels from Quote requested, Quote sent, Deposit due and Booked', () => {
    for (const from of ['quote_requested', 'quote_sent', 'deposit_due', 'booked'] as const) {
      expect(can(from, 'cancelled')).toBe(true);
    }
  });

  it('never cancels once the job has started', () => {
    expect(can('on_progress', 'cancelled')).toBe(false);
  });

  it('never uses Pending', () => {
    expect(can('quote_requested', 'pending')).toBe(false);
    expect(BOOKING_TRANSITIONS.quote.pending).toEqual([]);
  });
});

describe('auto-cancel timing (decided 2026-12-13, revised)', () => {
  const start = new Date('2026-12-14T10:00:00Z');
  const hoursBefore = (h: number) => new Date(start.getTime() - h * 3_600_000);

  it('a Pending standard booking cancels 1 hour before its start', () => {
    expect(pendingDeadline(start)).toEqual(hoursBefore(1));
  });

  it('a Pending standard booking gets a reminder every 2 hours before its start, oldest first', () => {
    expect(pendingReminderTimes(hoursBefore(7), start)).toEqual([hoursBefore(6), hoursBefore(4), hoursBefore(2)]);
    expect(pendingReminderTimes(hoursBefore(6), start)).toEqual([hoursBefore(4), hoursBefore(2)]);
  });

  it('no reminder when the booking is submitted 2 hours or less before its start', () => {
    expect(pendingReminderTimes(hoursBefore(2), start)).toEqual([]);
    expect(pendingReminderTimes(new Date(hoursBefore(2).getTime() + 60_000), start)).toEqual([]);
    expect(pendingReminderTimes(new Date(hoursBefore(2).getTime() - 60_000), start)).toEqual([hoursBefore(2)]);
  });

  it('a quote request cancels 6 hours before its start with no quote sent; the reminder comes 12 hours before', () => {
    expect(quoteDeadline(start)).toEqual(hoursBefore(6));
    expect(quoteReminderAt(hoursBefore(48), start)).toEqual(hoursBefore(12));
    expect(quoteReminderAt(hoursBefore(12), start)).toBeNull();
    expect(quoteReminderAt(hoursBefore(8), start)).toBeNull();
  });

  it('the windows in minutes', () => {
    expect([PENDING_CANCEL_BEFORE_START_MINUTES, PENDING_REMINDER_EVERY_MINUTES, QUOTE_CANCEL_BEFORE_START_MINUTES, QUOTE_REMINDER_BEFORE_START_MINUTES]).toEqual([60, 120, 360, 720]);
  });
});

describe('reschedule timing (decided 2026-12-13)', () => {
  const start = new Date('2026-12-14T10:00:00Z');
  const hoursBefore = (h: number) => new Date(start.getTime() - h * 3_600_000);

  it('the customer can ask until 2 hours before the start; the provider can accept until 1 hour before', () => {
    expect(rescheduleRequestDeadline(start)).toEqual(hoursBefore(2));
    expect(rescheduleAnswerDeadline(start)).toEqual(hoursBefore(1));
    expect([RESCHEDULE_REQUEST_BEFORE_START_MINUTES, RESCHEDULE_ANSWER_BEFORE_START_MINUTES]).toEqual([120, 60]);
  });
});

describe('BookingReference', () => {
  it('is SRN-YYMM-NNNN, growing to 5 digits past 9999 in a month', () => {
    expect(BookingReference.safeParse('SRN-2612-0001').success).toBe(true);
    expect(BookingReference.safeParse('SRN-2612-10000').success).toBe(true);
    expect(BookingReference.safeParse('SRN-2612-001').success).toBe(false);
    expect(BookingReference.safeParse('SRN-2612-100000').success).toBe(false);
  });
});

describe('CreateBookingRequest', () => {
  const svc = (n: number) => `0190a000-0000-7000-8000-0000000000d${n}`;
  const base = { services: [{ serviceId: svc(1) }], address: { savedAddressId: '0190a000-0000-7000-8000-0000000000e1' } };
  const at = '2026-12-20T03:00:00.000Z';

  it('takes a start time or a full-day date, not both or neither; quantity defaults to 1', () => {
    expect(CreateBookingRequest.parse({ ...base, start: at }).services[0]!.quantity).toBe(1);
    expect(CreateBookingRequest.safeParse({ ...base, date: '2026-12-20' }).success).toBe(true);
    expect(CreateBookingRequest.safeParse(base).success).toBe(false);
    expect(CreateBookingRequest.safeParse({ ...base, start: at, date: '2026-12-20' }).success).toBe(false);
  });

  it('a new address needs its pin; a saved one is only its id', () => {
    const typed = { address: 'Jl. Melati 12, Bekasi', lat: -6.24, lng: 106.99 };
    expect(CreateBookingRequest.safeParse({ ...base, start: at, address: typed }).success).toBe(true);
    expect(CreateBookingRequest.safeParse({ ...base, start: at, address: { address: 'Jl. Melati 12, Bekasi' } }).success).toBe(false);
    expect(CreateBookingRequest.safeParse({ ...base, start: at, address: { savedAddressId: base.address.savedAddressId, lat: 1 } }).success).toBe(false);
  });

  it('quantity is a whole number from 1 to 50', () => {
    for (const quantity of [0, 51, 1.5]) {
      expect(CreateBookingRequest.safeParse({ ...base, start: at, services: [{ serviceId: svc(1), quantity }] }).success).toBe(false);
    }
  });

  it('holds 1 to 5 different services', () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => ({ serviceId: svc(i + 1), quantity: 1 }));
    expect(MAX_BOOKING_SERVICES).toBe(5);
    expect(CreateBookingRequest.safeParse({ ...base, start: at, services: many(5) }).success).toBe(true);
    expect(CreateBookingRequest.safeParse({ ...base, start: at, services: many(6) }).success).toBe(false);
    expect(CreateBookingRequest.safeParse({ ...base, start: at, services: [] }).success).toBe(false);
    expect(CreateBookingRequest.safeParse({ ...base, start: at, services: [{ serviceId: svc(1) }, { serviceId: svc(1), quantity: 2 }] }).success).toBe(false);
  });
});

describe('Answering a Pending booking (roadmap 6.3)', () => {
  it('confirm sends the version the screen showed and the operator it assigns (no confirm without one)', () => {
    const memberId = '0190a000-0000-7000-8000-000000000001';
    expect(ConfirmBookingRequest.parse({ version: 0, memberId })).toEqual({ version: 0, memberId });
    expect(ConfirmBookingRequest.safeParse({ version: 0 }).success).toBe(false);
    expect(ConfirmBookingRequest.safeParse({ version: -1, memberId }).success).toBe(false);
    expect(ConfirmBookingRequest.safeParse({ version: 1, memberId, extra: true }).success).toBe(false);
  });

  it('decline needs a reason of 1–500 characters, trimmed', () => {
    expect(DeclineBookingRequest.parse({ version: 2, reason: '  Fully booked  ' })).toEqual({ version: 2, reason: 'Fully booked' });
    expect(DeclineBookingRequest.safeParse({ version: 2, reason: '   ' }).success).toBe(false);
    expect(DeclineBookingRequest.safeParse({ version: 2, reason: 'x'.repeat(501) }).success).toBe(false);
  });

  it('a customer cancels with one of the reasons on the cancel sheet, and may add a note', () => {
    expect(CustomerCancelRequest.parse({ version: 1, reason: 'changed_plans' })).toEqual({ version: 1, reason: 'changed_plans' });
    expect(CustomerCancelRequest.parse({ version: 1, reason: 'other', note: '  Moving house ' })).toEqual({ version: 1, reason: 'other', note: 'Moving house' });
    for (const reason of ['found_another_provider', 'wrong_details']) expect(CustomerCancelRequest.safeParse({ version: 1, reason }).success).toBe(true);
    expect(CustomerCancelRequest.safeParse({ version: 1 }).success).toBe(false);
    expect(CustomerCancelRequest.safeParse({ version: 1, reason: 'too expensive' }).success).toBe(false);
    expect(CustomerCancelRequest.safeParse({ version: 1, reason: 'other', note: 'x'.repeat(501) }).success).toBe(false);
  });

  it('the provider cancels with a reason the customer sees, like decline', () => {
    expect(ProviderCancelRequest.parse({ version: 3, reason: ' Operator sick ' })).toEqual({ version: 3, reason: 'Operator sick' });
    expect(ProviderCancelRequest.safeParse({ version: 3, reason: ' ' }).success).toBe(false);
    expect(CancelBookingErrorCode.options).toEqual(['BOOKING_LOCKED', 'USE_DECLINE', 'INVALID_TRANSITION']);
  });

  it('the answer gives the new status and version', () => {
    const id = '0190a000-0000-7000-8000-0000000000b1';
    const operatorMemberId = '0190a000-0000-7000-8000-000000000001';
    expect(BookingChange.parse({ id, status: 'booked', version: 1, operatorMemberId })).toEqual({ id, status: 'booked', version: 1, operatorMemberId });
    expect(BookingChange.parse({ id, status: 'cancelled', version: 1, operatorMemberId: null }).operatorMemberId).toBeNull();
  });
});

describe('Reschedule (roadmap 6.6)', () => {
  const id = '0190a000-0000-7000-8000-0000000000b1';

  it('the customer asks for a start time, or a date for a full-day booking', () => {
    expect(RescheduleBookingRequest.parse({ version: 2, start: '2026-12-18T04:00:00.000Z' })).toEqual({ version: 2, start: '2026-12-18T04:00:00.000Z' });
    expect(RescheduleBookingRequest.parse({ version: 2, date: '2026-12-21' })).toEqual({ version: 2, date: '2026-12-21' });
    expect(RescheduleBookingRequest.safeParse({ version: 2 }).success).toBe(false);
    expect(RescheduleBookingRequest.safeParse({ version: 2, start: '2026-12-18T04:00:00.000Z', date: '2026-12-21' }).success).toBe(false);
    expect(RescheduleBookingRequest.safeParse({ start: '2026-12-18T04:00:00.000Z' }).success).toBe(false);
  });

  it('withdraw needs the version; decline a reason the customer sees; accept the operator who will do it', () => {
    expect(WithdrawRescheduleRequest.parse({ version: 3 })).toEqual({ version: 3 });
    expect(DeclineRescheduleRequest.parse({ version: 3, reason: ' Fully booked then ' })).toEqual({ version: 3, reason: 'Fully booked then' });
    expect(DeclineRescheduleRequest.safeParse({ version: 3, reason: ' ' }).success).toBe(false);
    expect(DeclineRescheduleRequest.safeParse({ version: 3 }).success).toBe(false);
    expect(AcceptRescheduleRequest.parse({ version: 3, memberId: id })).toEqual({ version: 3, memberId: id });
    expect(AcceptRescheduleRequest.safeParse({ version: 3 }).success).toBe(false);
  });

  it('a request is pending until accepted, declined, withdrawn, expired or the booking is cancelled', () => {
    expect(RescheduleRequestStatus.options).toEqual(['pending', 'accepted', 'declined', 'withdrawn', 'expired', 'cancelled']);
  });

  it('the result gives the booking’s time and version and the request', () => {
    const request = { id, status: 'pending', startsAt: '2026-12-18T07:00:00.000Z', endsAt: '2026-12-18T08:00:00.000Z', allDay: false, requestedAt: '2026-12-14T02:00:00.000Z', answerBy: '2026-12-18T02:00:00.000Z', decidedAt: null, reason: null };
    expect(RescheduleRequestView.parse(request)).toEqual(request);
    const result = { id, status: 'booked', version: 4, startsAt: '2026-12-18T03:00:00.000Z', endsAt: '2026-12-18T04:00:00.000Z', allDay: false, reschedule: request };
    expect(RescheduleResult.parse(result)).toEqual(result);
    expect(RescheduleResult.parse({ ...result, status: 'pending', reschedule: null }).reschedule).toBeNull();
  });

  it('lists the refusals the apps translate', () => {
    expect(RescheduleErrorCode.options).toEqual([
      'BOOKING_LOCKED',
      'INVALID_TRANSITION',
      'RESCHEDULE_PENDING',
      'NO_RESCHEDULE_REQUEST',
      'RESCHEDULE_EXPIRED',
      'SAME_TIME',
      'SLOT_TAKEN',
      'SLOT_NOT_OFFERED',
    ]);
  });

  it('the appointment reminder comes 2 hours before the start', () => {
    const start = new Date('2026-11-21T03:00:00.000Z');
    expect(APPOINTMENT_REMINDER_BEFORE_START_MINUTES).toBe(120);
    expect(appointmentReminderAt(start)).toEqual(new Date('2026-11-21T01:00:00.000Z'));
  });
});

describe('the person in charge reminder (12.4)', () => {
  const first = new Date('2027-01-09T01:00:00.000Z');
  it('the Owner and Admins are reminded 24 hours and 2 hours before the first day while nobody is in charge; only times still ahead', () => {
    expect(picReminderTimes(first, new Date('2027-01-01T00:00:00.000Z'))).toEqual([new Date('2027-01-08T01:00:00.000Z'), new Date('2027-01-08T23:00:00.000Z')]);
    expect(picReminderTimes(first, new Date('2027-01-08T01:00:00.000Z'))).toEqual([new Date('2027-01-08T23:00:00.000Z')]);
    expect(picReminderTimes(first, new Date('2027-01-08T23:00:00.000Z'))).toEqual([]);
  });
});
