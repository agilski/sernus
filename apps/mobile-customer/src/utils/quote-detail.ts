import type { CustomerBookingDetail, QuoteView } from '@sernus/contracts';
import type { Locale } from '@sernus/i18n';

import { addDays, quoteDates } from './quote-form';

/**
 * The C06 state a quote is in: 1 Requested, 2 Quote received, 3 Deposit due (a rejected proof is read
 * from the payments), 3 Deposit review, 4 Booked, 5 On progress, 6 Finished, 7 Completed, 8 Expired,
 * 9 No response, 9b Declined, and `cancelled` for every other cancellation (9c-9f refunds, 9g-9h by
 * Sernus, the deposit not paid, cancelled by either side; roadmap 15.9 parts 1-4).
 */
export type QuoteState =
  | 'requested'
  | 'received'
  | 'deposit'
  | 'depositReview'
  | 'booked'
  | 'onProgress'
  | 'finished'
  | 'completed'
  | 'expired'
  | 'declined'
  | 'noResponse'
  | 'cancelled';

export function quoteStateOf(b: Pick<CustomerBookingDetail, 'status' | 'cancellation' | 'quote' | 'deposit'>): QuoteState {
  switch (b.status) {
    case 'quote_requested':
      return 'requested';
    case 'quote_sent':
      return 'received';
    case 'deposit_due':
      return b.deposit?.proofWaiting ? 'depositReview' : 'deposit';
    case 'booked':
      return 'booked';
    case 'on_progress':
      return 'onProgress';
    case 'finished':
      return 'finished';
    case 'completed':
      return 'completed';
    case 'expired':
      return 'expired';
    case 'cancelled':
      if (b.cancellation?.kind === 'declined') return 'declined';
      // Auto-cancelled before any quote came; with a quote it was the deposit that never came.
      if (b.cancellation?.kind === 'auto_cancelled' && b.quote === null) return 'noResponse';
      return 'cancelled';
    default:
      // A status a quote never has (pending, on_the_way): read it as cancelled rather than guess.
      return 'cancelled';
  }
}

/**
 * The quote's own days (owner decided 2027-02-16 to show them): days in a row at the same times as the
 * range and then the times ("Sat 5 - Sun 6 Dec 2026", "08:00 - 17:00"); otherwise one line per day.
 */
export function quoteDays(schedule: QuoteView['schedule'], locale: Locale): string[] {
  const first = schedule[0];
  if (!first) return [];
  const sameTimes = schedule.every((d) => d.start === first.start && d.end === first.end);
  const inARow = schedule.every((d, i) => d.date === addDays(first.date, i));
  if (sameTimes && inARow) return [quoteDates(first.date, schedule.length, locale), `${first.start} - ${first.end}`];
  return schedule.map((d) => `${quoteDates(d.date, 1, locale)}, ${d.start} - ${d.end}`);
}

/** Cancel closes this long before the start (product.md → Action rules). */
const LOCK_MS = 2 * 3_600_000;

/**
 * A Booked quote the customer can still cancel in the app: only without a deposit, until 2 hours before
 * the first day (decided 2026-12-31); after a deposit the provider decides. The server still decides.
 */
export function canCancelBooked(b: Pick<CustomerBookingDetail, 'status' | 'deposit' | 'startsAt'>, now: number): boolean {
  return b.status === 'booked' && b.deposit === null && now < Date.parse(b.startsAt) - LOCK_MS;
}
