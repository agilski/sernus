import { Inject, Injectable } from '@nestjs/common';
import type { BookingStatus } from '@sernus/contracts';
import { BOOKING_REPOSITORY, type BookingRepository } from './ports/booking.repository.js';

/** A booking as reviews needs it: whose, which business, the service booked and when it was paid. */
export interface ReviewableBooking {
  id: string;
  orgId: string;
  customerId: string;
  status: BookingStatus;
  serviceTitle: string;
  /** When it became Completed; null before. */
  completedAt: Date | null;
}

/** Bookings for reviews (exported by BookingModule, roadmap 11.1): read only. */
@Injectable()
export class ReviewableBookings {
  constructor(@Inject(BOOKING_REPOSITORY) private readonly bookings: BookingRepository) {}

  async get(bookingId: string): Promise<ReviewableBooking | null> {
    const booking = (await this.bookings.get(bookingId))?.snapshot();
    if (!booking) return null;
    const { id, orgId, customerId, status, serviceTitle } = booking;
    const completedAt = status === 'completed' ? ((await this.completedAt([id])).get(id) ?? null) : null;
    return { id, orgId, customerId, status, serviceTitle, completedAt };
  }

  /** When each of these bookings became Completed (others left out). */
  async completedAt(bookingIds: readonly string[]): Promise<Map<string, Date>> {
    const histories = await this.bookings.histories(bookingIds);
    return completionTimes(histories);
  }
}

/** The last move to Completed in each history. */
export function completionTimes(histories: ReadonlyMap<string, readonly { to: BookingStatus; at: Date }[]>): Map<string, Date> {
  return new Map(
    [...histories].flatMap(([id, rows]) => {
      const done = [...rows].reverse().find((r) => r.to === 'completed');
      return done ? [[id, done.at] as const] : [];
    }),
  );
}
