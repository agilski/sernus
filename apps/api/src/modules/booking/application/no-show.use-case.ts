import { Inject, Injectable } from '@nestjs/common';
import type { BookingChange, CustomerNotThereRequest, TechnicianDidntComeRequest } from '@sernus/contracts';
import type { MemberContext } from '../../../shared/application/access/provider-policy.js';
import type { AuthUser } from '../../../shared/application/auth-user.js';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { UNIT_OF_WORK, type UnitOfWork } from '../../../shared/application/unit-of-work.js';
import { RuleViolationError } from '../../../shared/domain/errors.js';
import { BookingStore } from './booking-store.js';
import { JobMembers } from './job-members.js';
import { BOOKING_SLOTS, type BookingSlots } from './ports/booking-sources.port.js';

/** The no-show photo (media, subject `booking_no_show`): the member's own `work_evidence` photo, its upload begun from `uploadedFrom`. */
export interface NoShowPhotos {
  attach(mediaId: string, by: string, bookingId: string, uploadedFrom: Date): Promise<boolean>;
}
export const NO_SHOW_PHOTOS = Symbol('NoShowPhotos');

/**
 * LC-14 "Customer not there" (8.3): the member on the job cancels from On the way once they have
 * waited 30 minutes at the address, with a photo. Exported for tracking, which owns the route and
 * knows when they arrived (the first point within 100 m of the pin). The booking, the photo and the
 * slot release commit together; the trip ends through tracking's handler, the assignment through dispatch's.
 */
@Injectable()
export class CustomerNotThereUseCase {
  constructor(
    private readonly store: BookingStore,
    private readonly jobs: JobMembers,
    @Inject(BOOKING_SLOTS) private readonly slots: BookingSlots,
    @Inject(NO_SHOW_PHOTOS) private readonly photos: NoShowPhotos,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  execute(member: MemberContext, bookingId: string, body: CustomerNotThereRequest, arrivedAt: Date | null): Promise<BookingChange> {
    return this.uow.run(async () => {
      const booking = await this.store.forChange(bookingId, member.orgId, body.version);
      const { actor } = await this.jobs.actorOf(member, bookingId);
      booking.customerNotThere({ actor, now: this.clock.now(), arrivedAt, photoMediaId: body.mediaId });
      // customerNotThere refuses a booking with no arrival, so arrivedAt is set here. The photo must be taken there and then.
      if (!(await this.photos.attach(body.mediaId, member.userId, bookingId, arrivedAt!))) {
        throw new RuleViolationError('INVALID_PHOTO', 'Take the photo at the address and upload it as work evidence (your own, not used elsewhere)');
      }
      await this.store.save(booking);
      await this.slots.release(bookingId, 'cancelled');
      const b = booking.snapshot();
      return { id: b.id, status: b.status, version: b.version + 1, operatorMemberId: null };
    });
  }
}

/**
 * LC-15 "Technician didn't come" (8.3): the customer cancels a standard booking nobody started
 * the trip for, from 1 hour after its start. The report to Sernus opens from the event (13.1).
 */
@Injectable()
export class TechnicianDidntComeUseCase {
  constructor(
    private readonly store: BookingStore,
    @Inject(BOOKING_SLOTS) private readonly slots: BookingSlots,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  execute(user: AuthUser, bookingId: string, body: TechnicianDidntComeRequest): Promise<BookingChange> {
    return this.uow.run(async () => {
      const booking = await this.store.forCustomerChange(bookingId, user.userId, body.version);
      booking.technicianDidntCome({ actor: { kind: 'customer', userId: user.userId }, now: this.clock.now() });
      await this.store.save(booking);
      await this.slots.release(bookingId, 'cancelled');
      const b = booking.snapshot();
      return { id: b.id, status: b.status, version: b.version + 1, operatorMemberId: null };
    });
  }
}
