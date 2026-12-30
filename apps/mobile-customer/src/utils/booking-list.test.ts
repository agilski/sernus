import type { CustomerBookingCard } from '@sernus/contracts';

import { aBookingCard } from './test-bookings';
import { cardLine, monthSections, pastActions } from './booking-list';

const HOUR = 3_600_000;
const now = Date.parse('2025-11-13T03:30:00.000Z');

describe('cardLine: the coloured line under a My Bookings card', () => {
  it('Pending counts down to the auto-cancel in hours, then minutes, muted', () => {
    expect(cardLine(aBookingCard({ status: 'pending', confirmBy: new Date(now + 23 * HOUR).toISOString() }), now)).toEqual({ key: 'pending', wait: { hours: 23, minutes: 0 }, muted: true });
    expect(cardLine(aBookingCard({ status: 'pending', confirmBy: new Date(now + 40 * 60_000).toISOString() }), now)).toEqual({ key: 'pending', wait: { hours: 0, minutes: 40 }, muted: true });
    expect(cardLine(aBookingCard({ status: 'pending', confirmBy: null }), now)).toEqual({ key: 'pendingNoWait', muted: true });
  });

  it('Booked says confirmed, or that a new time waits for the provider', () => {
    expect(cardLine(aBookingCard({ status: 'booked' }), now)).toEqual({ key: 'booked', muted: false });
    const reschedule = { status: 'pending' as const, startsAt: '2025-11-15T03:30:00.000Z', endsAt: '2025-11-15T04:30:00.000Z', allDay: false, answerBy: '2025-11-14T02:30:00.000Z' };
    expect(cardLine(aBookingCard({ status: 'booked', reschedule }), now)).toEqual({ key: 'rescheduleRequested', muted: false });
  });

  it('On the way, On progress, Finished and Completed have their own lines', () => {
    expect(cardLine(aBookingCard({ status: 'on_the_way' }), now).key).toBe('onTheWay');
    expect(cardLine(aBookingCard({ status: 'on_progress' }), now).key).toBe('onProgress');
    expect(cardLine(aBookingCard({ status: 'finished' }), now).key).toBe('finished');
    expect(cardLine(aBookingCard({ status: 'completed' }), now).key).toBe('completed');
  });

  it('a cancelled card says how it was cancelled; Sernus-side cancels read as automatic', () => {
    const kind = (cancellation: CustomerBookingCard['cancellation']) => cardLine(aBookingCard({ status: 'cancelled', cancellation }), now).key;
    expect(kind('by_customer')).toBe('cancelled.by_customer');
    expect(kind('by_provider')).toBe('cancelled.by_provider');
    expect(kind('declined')).toBe('cancelled.declined');
    expect(kind('auto_cancelled')).toBe('cancelled.auto_cancelled');
    expect(kind('provider_suspended')).toBe('cancelled.auto_cancelled');
    expect(kind('customer_banned')).toBe('cancelled.customer_banned');
    expect(kind('customer_not_there')).toBe('cancelled.customer_not_there');
    expect(kind('technician_didnt_come')).toBe('cancelled.technician_didnt_come');
    expect(kind(null)).toBe('cancelled.other');
  });

  it('quote steps: waiting for the quote is muted; expired is muted too', () => {
    expect(cardLine(aBookingCard({ type: 'quote', status: 'quote_requested' }), now)).toEqual({ key: 'quoteRequested', muted: true });
    expect(cardLine(aBookingCard({ type: 'quote', status: 'quote_sent' }), now)).toEqual({ key: 'quoteSent', muted: false });
    expect(cardLine(aBookingCard({ type: 'quote', status: 'deposit_due' }), now)).toEqual({ key: 'depositDue', muted: false });
    expect(cardLine(aBookingCard({ type: 'quote', status: 'expired' }), now)).toEqual({ key: 'expired', muted: true });
  });
});

describe('monthSections: Past grouped by month on the phone’s clock, in list order', () => {
  it('starts a new section when the month changes', () => {
    const a = aBookingCard({ id: 'a', startsAt: '2026-11-14T03:30:00.000Z' });
    const b = aBookingCard({ id: 'b', startsAt: '2026-11-01T03:30:00.000Z' });
    const c = aBookingCard({ id: 'c', startsAt: '2026-10-22T02:00:00.000Z' });
    expect(monthSections([a, b, c], 'Asia/Jakarta')).toEqual([
      { month: '2026-11', data: [a, b] },
      { month: '2026-10', data: [c] },
    ]);
  });

  it('uses the local day: 31 Oct 23:30 UTC is 1 Nov in Jakarta', () => {
    const late = aBookingCard({ startsAt: '2026-10-31T23:30:00.000Z' });
    expect(monthSections([late], 'Asia/Jakarta')[0]?.month).toBe('2026-11');
  });
});

describe('pastActions: Leave a review or the stars, then Book again or Request again', () => {
  const open = { rating: null, openUntil: new Date(now + 24 * HOUR).toISOString() };

  it('a completed standard booking with the review open: Leave a review and Book again', () => {
    expect(pastActions(aBookingCard({ status: 'completed', review: open }), now)).toEqual({ review: 'leave', rating: null, again: 'book' });
  });

  it('shows the stars once rated, and nothing once the review window closed', () => {
    expect(pastActions(aBookingCard({ status: 'completed', review: { rating: 5, openUntil: null } }), now)).toEqual({ review: 'rating', rating: 5, again: 'book' });
    expect(pastActions(aBookingCard({ status: 'completed', review: { rating: null, openUntil: new Date(now - 1).toISOString() } }), now).review).toBeNull();
  });

  it('a cancelled booking only offers Book again; a quote offers Request again', () => {
    expect(pastActions(aBookingCard({ status: 'cancelled', review: null }), now)).toEqual({ review: null, rating: null, again: 'book' });
    expect(pastActions(aBookingCard({ type: 'quote', status: 'expired' }), now).again).toBe('request');
  });

  it('no Book again when the service is gone (a custom quote request has no service id)', () => {
    expect(pastActions(aBookingCard({ status: 'cancelled', service: { id: null, title: 'Gone' } }), now).again).toBeNull();
    expect(pastActions(aBookingCard({ type: 'quote', status: 'expired', service: { id: null, title: 'Wedding' } }), now).again).toBe('request');
  });

  it('an active card has no actions', () => {
    expect(pastActions(aBookingCard({ status: 'booked' }), now)).toEqual({ review: null, rating: null, again: null });
  });
});
