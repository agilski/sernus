import { Inject, Injectable } from '@nestjs/common';
import type { BookingChange, CustomerCancelRequest, ProviderCancelRequest } from '@sernus/contracts';
import type { MemberContext } from '../../../shared/application/access/provider-policy.js';
import type { AuthUser } from '../../../shared/application/auth-user.js';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { UNIT_OF_WORK, type UnitOfWork } from '../../../shared/application/unit-of-work.js';
import type { Booking, CancelReason } from '../domain/booking.js';
import { BookingStore } from './booking-store.js';
import { BOOKING_SLOTS, type BookingSlots } from './ports/booking-sources.port.js';

/**
 * Saves the cancel, then releases the slot in the same unit of work (the booking row before the
 * business's slot lock, the order confirm and decline use). The operator's assignment ends through
 * dispatch's outbox handler; a Pending booking's auto-cancel job goes with booking.clear-timers.
 */
abstract class Cancel {
  constructor(
    protected readonly store: BookingStore,
    private readonly slots: BookingSlots,
    private readonly uow: UnitOfWork,
    protected readonly clock: Clock,
  ) {}

  protected cancelWith(load: () => Promise<Booking>, cancel: (booking: Booking) => void): Promise<BookingChange> {
    return this.uow.run(async () => {
      const booking = await load();
      cancel(booking);
      await this.store.save(booking);
      const b = booking.snapshot();
      await this.slots.release(b.id, 'cancelled');
      return { id: b.id, status: b.status, version: b.version + 1, operatorMemberId: null };
    });
  }
}

/** RC-07: the customer cancels their Pending or Booked booking until 2 hours before the start, picking a reason. */
@Injectable()
export class CustomerCancelBookingUseCase extends Cancel {
  constructor(store: BookingStore, @Inject(BOOKING_SLOTS) slots: BookingSlots, @Inject(UNIT_OF_WORK) uow: UnitOfWork, @Inject(CLOCK) clock: Clock) {
    super(store, slots, uow, clock);
  }

  execute(user: AuthUser, bookingId: string, body: CustomerCancelRequest): Promise<BookingChange> {
    const reason: CancelReason = { code: body.reason, note: body.note ?? null };
    return this.cancelWith(
      () => this.store.forCustomerChange(bookingId, user.userId, body.version),
      (b) => b.cancel({ actor: { kind: 'customer', userId: user.userId }, now: this.clock.now(), reason }),
    );
  }
}

/** RC-09: the Owner or an Admin cancels a Booked booking until 2 hours before the start, with a reason the customer sees. */
@Injectable()
export class ProviderCancelBookingUseCase extends Cancel {
  constructor(store: BookingStore, @Inject(BOOKING_SLOTS) slots: BookingSlots, @Inject(UNIT_OF_WORK) uow: UnitOfWork, @Inject(CLOCK) clock: Clock) {
    super(store, slots, uow, clock);
  }

  execute(member: MemberContext, bookingId: string, body: ProviderCancelRequest): Promise<BookingChange> {
    const { userId, orgId, role } = member;
    return this.cancelWith(
      () => this.store.forChange(bookingId, orgId, body.version),
      (b) => b.cancel({ actor: { kind: 'member', userId, orgId, role, assigned: false }, now: this.clock.now(), reason: { text: body.reason } }),
    );
  }
}
