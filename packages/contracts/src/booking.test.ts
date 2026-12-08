import { describe, expect, it } from 'vitest';
import { BOOKING_TRANSITIONS, BookingStatus, canTransition } from './booking.js';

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
