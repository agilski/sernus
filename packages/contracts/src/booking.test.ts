import { describe, expect, it } from 'vitest';
import { BookingReference } from './common.js';
import {
  BOOKING_TRANSITIONS,
  BookingStatus,
  PENDING_CANCEL_BEFORE_START_MINUTES,
    QUOTE_CANCEL_BEFORE_START_MINUTES,
  QUOTE_REMINDER_BEFORE_START_MINUTES,
  canTransition,
  pendingDeadline,
  pendingReminderTimes,
  rescheduleRequestDeadline,
  rescheduleAnswerDeadline,
  RESCHEDULE_REQUEST_BEFORE_START_MINUTES,
  RESCHEDULE_ANSWER_BEFORE_START_MINUTES,
  PENDING_REMINDER_EVERY_MINUTES,
  quoteDeadline,
  quoteReminderAt,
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
