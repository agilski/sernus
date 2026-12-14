import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { MEMBERSHIP_LOOKUP, type MembershipLookup } from '../../../shared/application/access/membership-lookup.port.js';
import { MediaService } from '../../media/application/media.service.js';
import { JobMembers } from '../application/job-members.js';
import { BOOKING_REPOSITORY, type BookingRepository } from '../application/ports/booking.repository.js';
import { BOOKING_MEDIA_SUBJECT, EVIDENCE_MEDIA_SUBJECT, NO_SHOW_MEDIA_SUBJECT } from './adapters.js';

/**
 * Who opens a booking's files through /media/:id: its customer, its business's team and Sernus
 * admin. Work evidence as GET /provider/jobs/:id/evidence: the Owner, Admins and the member on the
 * job (not every operator), and the customer only from Finished on (8.2). The "Customer not there"
 * photo (8.3): the same team and the booking's customer (shown with the cancellation, to dispute it).
 */
@Injectable()
export class BookingMediaRule implements OnModuleInit {
  constructor(
    private readonly media: MediaService,
    @Inject(BOOKING_REPOSITORY) private readonly bookings: BookingRepository,
    @Inject(MEMBERSHIP_LOOKUP) private readonly memberships: MembershipLookup,
    private readonly jobs: JobMembers,
  ) {}

  onModuleInit() {
    this.media.rules.allow(BOOKING_MEDIA_SUBJECT, async (viewer, bookingId) => {
      if (viewer.kind === 'admin') return true;
      const booking = (await this.bookings.get(bookingId))?.snapshot();
      if (!booking) return false;
      if (viewer.kind === 'customer') return booking.customerId === viewer.userId;
      return (await this.memberships.findActive(viewer.userId))?.orgId === booking.orgId;
    });
    this.media.rules.allow(EVIDENCE_MEDIA_SUBJECT, async (viewer, bookingId) => {
      if (viewer.kind === 'admin') return true;
      const booking = (await this.bookings.get(bookingId))?.snapshot();
      if (!booking) return false;
      if (viewer.kind === 'customer') return booking.customerId === viewer.userId && (booking.status === 'finished' || booking.status === 'completed');
      return this.onTheJobTeam(viewer.userId, booking.orgId, bookingId);
    });
    this.media.rules.allow(NO_SHOW_MEDIA_SUBJECT, async (viewer, bookingId) => {
      if (viewer.kind === 'admin') return true;
      const booking = (await this.bookings.get(bookingId))?.snapshot();
      if (!booking) return false;
      if (viewer.kind === 'customer') return booking.customerId === viewer.userId;
      return this.onTheJobTeam(viewer.userId, booking.orgId, bookingId);
    });
  }

  /** The business's Owner and Admins, and the member on the job (as GET /provider/jobs/:id/evidence). */
  private async onTheJobTeam(userId: string, orgId: string, bookingId: string): Promise<boolean> {
    const member = await this.memberships.findActive(userId);
    if (member?.orgId !== orgId) return false;
    if (member.role === 'owner' || member.role === 'admin') return true;
    return (await this.jobs.actorOf({ userId, ...member }, bookingId)).actor.assigned;
  }
}
