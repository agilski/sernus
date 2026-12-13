import { Inject, Injectable } from '@nestjs/common';
import type { BookingChange, ConfirmBookingRequest, DeclineBookingRequest } from '@sernus/contracts';
import type { MemberContext } from '../../../shared/application/access/provider-policy.js';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { UNIT_OF_WORK, type UnitOfWork } from '../../../shared/application/unit-of-work.js';
import type { Booking, BookingActor } from '../domain/booking.js';
import { BookingStore } from './booking-store.js';
import { BOOKING_SLOTS, type BookingSlots } from './ports/booking-sources.port.js';

/** The member as the booking sees them; `assigned` matters only for job steps (6.4). */
const asActor = ({ userId, orgId, role }: MemberContext): BookingActor => ({ kind: 'member', userId, orgId, role, assigned: false });

/** After a successful save the stored version is one more than the loaded one. */
const changed = (booking: Booking): BookingChange => {
  const b = booking.snapshot();
  return { id: b.id, status: b.status, version: b.version + 1 };
};

/** Owner or Admin: Pending → Booked until 1 hour before the start. The auto-cancel job goes after commit (outbox). */
@Injectable()
export class ConfirmBookingUseCase {
  constructor(
    private readonly store: BookingStore,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(member: MemberContext, bookingId: string, body: ConfirmBookingRequest): Promise<BookingChange> {
    const booking = await this.store.forChange(bookingId, member.orgId, body.version);
    booking.confirm({ actor: asActor(member), now: this.clock.now() });
    await this.store.save(booking);
    return changed(booking);
  }
}

/** Owner or Admin: Pending → Cancelled with a reason the customer sees; the slot is released with it. */
@Injectable()
export class DeclineBookingUseCase {
  constructor(
    private readonly store: BookingStore,
    @Inject(BOOKING_SLOTS) private readonly slots: BookingSlots,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  execute(member: MemberContext, bookingId: string, body: DeclineBookingRequest): Promise<BookingChange> {
    return this.uow.run(async () => {
      const booking = await this.store.forChange(bookingId, member.orgId, body.version);
      booking.decline({ actor: asActor(member), now: this.clock.now(), reason: body.reason });
      await this.store.save(booking);
      await this.slots.release(bookingId, 'declined');
      return changed(booking);
    });
  }
}
