import type { BookingCancellation, CustomerBookingCard } from '@sernus/contracts';

import { dateOn } from './booking-dates';
import { hoursAndMinutes } from './booking-detail';

/** Display rules for C04 My Bookings. */

export type CardLineKey =
  | 'pending'
  | 'pendingNoWait'
  | 'booked'
  | 'rescheduleRequested'
  | 'onTheWay'
  | 'onProgress'
  | 'finished'
  | 'completed'
  | 'quoteRequested'
  | 'quoteSent'
  | 'depositDue'
  | 'expired'
  | `cancelled.${CancelLine}`;

type CancelLine = 'by_customer' | 'by_provider' | 'declined' | 'auto_cancelled' | 'customer_banned' | 'customer_not_there' | 'technician_didnt_come' | 'other';

/** The line's words (`bookings.line.<key>`), the auto-cancel wait for Pending, and whether it is grey rather than the status colour. */
export interface CardLine {
  key: CardLineKey;
  wait?: { hours: number; minutes: number };
  muted: boolean;
}

/** A suspended business's cancels read as automatic, like the detail's banner. */
const CANCEL_LINES: Record<BookingCancellation, CancelLine> = {
  by_customer: 'by_customer',
  by_provider: 'by_provider',
  declined: 'declined',
  auto_cancelled: 'auto_cancelled',
  provider_suspended: 'auto_cancelled',
  customer_banned: 'customer_banned',
  customer_not_there: 'customer_not_there',
  technician_didnt_come: 'technician_didnt_come',
};

/**
 * The status line under a card. Simple lines from what the card knows (owner decided 2027-02-11):
 * exact times, the ETA and payment details come with tracking (15.5) and payments (15.8).
 */
export function cardLine(card: CustomerBookingCard, now: number): CardLine {
  switch (card.status) {
    case 'pending':
      return card.confirmBy ? { key: 'pending', wait: hoursAndMinutes(Date.parse(card.confirmBy) - now), muted: true } : { key: 'pendingNoWait', muted: true };
    case 'booked':
      return { key: card.reschedule ? 'rescheduleRequested' : 'booked', muted: false };
    case 'on_the_way':
      return { key: 'onTheWay', muted: false };
    case 'on_progress':
      return { key: 'onProgress', muted: false };
    case 'finished':
      return { key: 'finished', muted: false };
    case 'completed':
      return { key: 'completed', muted: false };
    case 'quote_requested':
      return { key: 'quoteRequested', muted: true };
    case 'quote_sent':
      return { key: 'quoteSent', muted: false };
    case 'deposit_due':
      return { key: 'depositDue', muted: false };
    case 'expired':
      return { key: 'expired', muted: true };
    case 'cancelled':
      return { key: `cancelled.${card.cancellation ? CANCEL_LINES[card.cancellation] : 'other'}`, muted: false };
  }
}

export interface MonthSection {
  /** YYYY-MM on the phone's clock. */
  month: string;
  data: CustomerBookingCard[];
}

/** Past's month groups ("November 2026"), keeping the list's order (newest first). */
export function monthSections(cards: readonly CustomerBookingCard[], zone: string): MonthSection[] {
  const sections: MonthSection[] = [];
  for (const card of cards) {
    const month = dateOn(card.startsAt, zone).slice(0, 7);
    const last = sections.at(-1);
    if (last?.month === month) last.data.push(card);
    else sections.push({ month, data: [card] });
  }
  return sections;
}

export interface PastActions {
  /** Leave a review while it is open, the stars once given. */
  review: 'leave' | 'rating' | null;
  rating: number | null;
  /** Book again opens the form with the same service; Request again a new quote request. */
  again: 'book' | 'request' | null;
}

const PAST = new Set(['completed', 'cancelled', 'expired']);

/** The buttons on a Past card (C04 Past). */
export function pastActions(card: CustomerBookingCard, now: number): PastActions {
  if (!PAST.has(card.status)) return { review: null, rating: null, again: null };
  const review = card.review;
  const rated = review?.rating ?? null;
  const open = review?.openUntil != null && Date.parse(review.openUntil) > now;
  const again = card.type === 'quote' ? 'request' : card.service.id ? 'book' : null;
  return { review: rated !== null ? 'rating' : open ? 'leave' : null, rating: rated, again };
}
