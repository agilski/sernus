import { Inject, Injectable } from '@nestjs/common';
import { assertCustomerNotBanned } from './customer-ban.js';
import type { BookingChange, ConfirmBookingRequest, DeclineBookingRequest } from '@sernus/contracts';
import type { MemberContext } from '../../../shared/application/access/provider-policy.js';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { UNIT_OF_WORK, type UnitOfWork } from '../../../shared/application/unit-of-work.js';
import type { Booking, BookingActor } from '../domain/booking.js';
import { BookingStore } from './booking-store.js';
import { BOOKING_CUSTOMERS, BOOKING_PROVIDERS, BOOKING_SLOTS, type BookingCustomers, type BookingProviders, type BookingSlots } from './ports/booking-sources.port.js';
import { assertNotSuspended } from './provider-suspension.js';

/** The member as the booking sees them; `assigned` matters only for job steps (6.4). */
const asActor = ({ userId, orgId, role }: MemberContext): BookingActor => ({ kind: 'member', userId, orgId, role, assigned: false });

/** A booking's status and version after a change (dispatch adds who has the job). */
export type BookingVersion = Omit<BookingChange, 'operatorMemberId'>;

/** After a successful save the stored version is one more than the loaded one. */
const changed = (booking: Booking): BookingVersion => {
  const b = booking.snapshot();
  return { id: b.id, status: b.status, version: b.version + 1 };
};

/**
 * Owner or Admin: Pending → Booked until 1 hour before the start (exported for dispatch, which
 * owns the route: a booking is confirmed only with an operator free then, decided 2026-12-13).
 * `pin` runs after the save, in the same unit of work, so a refused operator rolls the confirm
 * back and the booking stays Pending. Saving first keeps one lock order with decline and cancel
 * (the booking row, then the business's slot lock), so they can't deadlock. The auto-cancel job
 * goes after commit (outbox).
 */
@Injectable()
export class ConfirmBookingUseCase {
  constructor(
    private readonly store: BookingStore,
    @Inject(BOOKING_PROVIDERS) private readonly providers: BookingProviders,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(BOOKING_CUSTOMERS) private readonly customers: BookingCustomers,
  ) {}

  execute(member: MemberContext, bookingId: string, body: Pick<ConfirmBookingRequest, 'version'>, pin: () => Promise<void> = async () => {}): Promise<BookingVersion> {
    return this.uow.run(async () => {
      const booking = await this.store.forChange(bookingId, member.orgId, body.version);
      await assertNotSuspended(this.providers, member.orgId);
      await assertCustomerNotBanned(this.customers, booking.snapshot().customerId);
      booking.confirm({ actor: asActor(member), now: this.clock.now() });
      await this.store.save(booking);
      await pin();
      return changed(booking);
    });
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
      return { ...changed(booking), operatorMemberId: null };
    });
  }
}
