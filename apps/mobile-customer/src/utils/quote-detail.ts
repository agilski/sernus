import type { CustomerBookingDetail, QuoteView } from '@sernus/contracts';
import type { Locale } from '@sernus/i18n';

import { addDays, quoteDates } from './quote-form';

/**
 * The C06 state a quote is in: built so far are 1 Requested, 2 Quote received, 8 Expired, 9 No response
 * and 9b Declined (roadmap 15.9 parts 1-2). `later` is everything from the deposit on, and the other
 * cancellations, which show Coming soon until parts 3-4.
 */
export type QuoteState = 'requested' | 'received' | 'expired' | 'declined' | 'noResponse' | 'later';

export function quoteStateOf(b: Pick<CustomerBookingDetail, 'status' | 'cancellation' | 'quote'>): QuoteState {
  switch (b.status) {
    case 'quote_requested':
      return 'requested';
    case 'quote_sent':
      return 'received';
    case 'expired':
      return 'expired';
    case 'cancelled':
      if (b.cancellation?.kind === 'declined') return 'declined';
      // Auto-cancelled before any quote came; with a quote it was the deposit that never came.
      if (b.cancellation?.kind === 'auto_cancelled' && b.quote === null) return 'noResponse';
      return 'later';
    default:
      return 'later';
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
