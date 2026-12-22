import { Inject, Injectable } from '@nestjs/common';
import type { BookingStatus, BookingType } from '@sernus/contracts';
import type { MemberContext } from '../../../shared/application/access/provider-policy.js';
import { JobMembers } from './job-members.js';
import { BOOKING_REPOSITORY, type BookingRepository } from './ports/booking.repository.js';

/** A booking as support needs it for a report (13.1). */
export interface ReportableBooking {
  id: string;
  orgId: string;
  customerId: string;
  referenceNo: string;
  type: BookingType;
  status: BookingStatus;
  serviceTitle: string;
  /** When it became Completed or Cancelled; null while ongoing. */
  endedAt: Date | null;
}

/** Bookings for reports (exported by BookingModule, roadmap 13.1): read only. */
@Injectable()
export class ReportableBookings {
  constructor(
    @Inject(BOOKING_REPOSITORY) private readonly bookings: BookingRepository,
    private readonly jobs: JobMembers,
  ) {}

  async get(bookingId: string): Promise<ReportableBooking | null> {
    const booking = (await this.bookings.get(bookingId))?.snapshot();
    if (!booking) return null;
    const ended = booking.status === 'completed' || booking.status === 'cancelled';
    const rows = ended ? ((await this.bookings.histories([booking.id])).get(booking.id) ?? []) : [];
    const last = [...rows].reverse().find((r) => r.to === booking.status);
    return {
      id: booking.id,
      orgId: booking.orgId,
      customerId: booking.customerId,
      referenceNo: booking.referenceNo,
      type: booking.type,
      status: booking.status,
      serviceTitle: booking.serviceTitle,
      endedAt: ended ? (last?.at ?? null) : null,
    };
  }

  /** Bookings by id (for lists); missing ones left out. */
  async many(bookingIds: readonly string[]): Promise<Map<string, { referenceNo: string; orgId: string; customerId: string }>> {
    const found = await Promise.all([...new Set(bookingIds)].map((id) => this.bookings.get(id)));
    return new Map(found.flatMap((b) => (b ? [[b.snapshot().id, { referenceNo: b.snapshot().referenceNo, orgId: b.snapshot().orgId, customerId: b.snapshot().customerId }] as const] : [])));
  }

  /** The member is the booking's operator or person in charge now. */
  async isOnTheJob(member: MemberContext, bookingId: string): Promise<boolean> {
    return (await this.jobs.actorOf(member, bookingId)).actor.assigned;
  }
}
