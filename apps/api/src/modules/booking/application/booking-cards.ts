import { Inject, Injectable } from '@nestjs/common';
import type { ChatBookingCard } from '@sernus/contracts';
import type { Booking } from '../domain/booking.js';
import { BOOKING_REPOSITORY, type BookingRepository } from './ports/booking.repository.js';

const cardOf = (booking: Booking): ChatBookingCard => {
  const b = booking.snapshot();
  return { id: b.id, referenceNo: b.referenceNo, serviceTitle: b.serviceTitle, status: b.status, startsAt: b.startsAt.toISOString(), endsAt: b.endsAt.toISOString(), allDay: b.allDay };
};

/**
 * Bookings as chat shows them (exported for messaging, roadmap 7.2): a card per booking in the thread
 * and the open booking strip, always as the booking is now.
 */
@Injectable()
export class BookingCards {
  constructor(@Inject(BOOKING_REPOSITORY) private readonly bookings: BookingRepository) {}

  async cardsOf(bookingIds: readonly string[]): Promise<Map<string, { card: ChatBookingCard; customerId: string; orgId: string }>> {
    const found = await Promise.all([...new Set(bookingIds)].map((id) => this.bookings.get(id)));
    return new Map(found.flatMap((b) => (b ? [[b.snapshot().id, { card: cardOf(b), customerId: b.snapshot().customerId, orgId: b.snapshot().orgId }] as const] : [])));
  }

  /** The customer's booking still going with the business (one at a time), else null. */
  async openWith(customerId: string, orgId: string): Promise<ChatBookingCard | null> {
    const id = await this.bookings.ongoingFor(customerId, orgId);
    const booking = id ? await this.bookings.get(id) : null;
    return booking ? cardOf(booking) : null;
  }
}
