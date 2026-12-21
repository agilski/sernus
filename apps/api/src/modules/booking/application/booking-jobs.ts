import { Inject, Injectable } from '@nestjs/common';
import type { BookingStatus, BookingType } from '@sernus/contracts';
import { NotFoundError } from '../../../shared/domain/errors.js';
import { BookingStore } from './booking-store.js';
import { BOOKING_REPOSITORY, type BookingRepository } from './ports/booking.repository.js';

/** A booking as dispatch sees it: who it belongs to, where it is, and its time. */
export interface BookingJob {
  id: string;
  orgId: string;
  type: BookingType;
  status: BookingStatus;
  version: number;
  startsAt: Date;
  endsAt: Date;
  allDay: boolean;
  /** The time a waiting reschedule request asks for, if one waits (the accept picker). */
  reschedule: { startsAt: Date; endsAt: Date; allDay: boolean } | null;
}

/** Bookings for dispatch (exported by BookingModule): read only; changes go through the booking use cases. */
@Injectable()
export class BookingJobs {
  constructor(
    private readonly store: BookingStore,
    @Inject(BOOKING_REPOSITORY) private readonly bookings: BookingRepository,
  ) {}

  /**
   * A booking of this business: not found for anyone else's (no hint it exists). With the version
   * the screen showed, an older one is a 409 naming who changed it.
   */
  async job(bookingId: string, orgId: string, seenVersion?: number): Promise<BookingJob> {
    const booking = seenVersion === undefined ? await this.bookings.get(bookingId) : await this.store.forChange(bookingId, orgId, seenVersion);
    if (!booking || booking.snapshot().orgId !== orgId) throw new NotFoundError('No such booking');
    const { id, type, status, version, startsAt, endsAt, allDay, reschedule } = booking.snapshot();
    return { id, orgId, type, status, version, startsAt, endsAt, allDay, reschedule: reschedule ? { startsAt: reschedule.startsAt, endsAt: reschedule.endsAt, allDay: reschedule.allDay } : null };
  }

  /** The statuses of these bookings (unknown ids left out). */
  async statuses(bookingIds: readonly string[]): Promise<Map<string, BookingStatus>> {
    const found = await Promise.all(bookingIds.map((id) => this.bookings.get(id)));
    return new Map(found.flatMap((b) => (b ? [[b.snapshot().id, b.snapshot().status] as const] : [])));
  }
}
