import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { MEMBERSHIP_LOOKUP, type MembershipLookup } from '../../../shared/application/access/membership-lookup.port.js';
import { MediaService } from '../../media/application/media.service.js';
import { JobMembers } from '../application/job-members.js';
import { BOOKING_REPOSITORY, type BookingRepository } from '../application/ports/booking.repository.js';
import { BOOKING_MEDIA_SUBJECT, EVIDENCE_MEDIA_SUBJECT } from './adapters.js';

/**
 * Who opens a booking's files through /media/:id: its customer, its business's team and Sernus
 * admin. Work evidence as GET /provider/jobs/:id/evidence: the Owner, Admins and the member on the
 * job (not every operator), and the customer only from Finished on (8.2).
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
      const member = await this.memberships.findActive(viewer.userId);
      if (member?.orgId !== booking.orgId) return false;
      if (member.role === 'owner' || member.role === 'admin') return true;
      return (await this.jobs.actorOf({ userId: viewer.userId, ...member }, bookingId)).actor.assigned;
    });
  }
}
