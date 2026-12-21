import { Inject, Injectable } from '@nestjs/common';
import type { BookingChange, BookingStatus } from '@sernus/contracts';
import type { MemberContext } from '../../../shared/application/access/provider-policy.js';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { UNIT_OF_WORK, type UnitOfWork } from '../../../shared/application/unit-of-work.js';
import { NotFoundError } from '../../../shared/domain/errors.js';
import type { Booking } from '../domain/booking.js';
import { BookingStore } from './booking-store.js';
import { BOOKING_REPOSITORY, type BookingRepository } from './ports/booking.repository.js';
import { BOOKING_SLOTS, type BookingSlots } from './ports/booking-sources.port.js';

/** A booking's deposit as billing needs it; `dueBy` is null while a proof waits or once paid. */
export interface DepositFacts {
  bookingId: string;
  orgId: string;
  customerId: string;
  status: BookingStatus;
  amount: number;
  dueBy: Date | null;
  proofWaiting: boolean;
  paidAt: Date | null;
  /** 6 hours before the first day: the latest the deposit can be due (and the provider's last reminder). */
  latest: Date;
}

/**
 * Billing's way into a quote's deposit (12.3, exported). Billing owns the payment; the booking keeps
 * the deadline and moves with it. Each change runs billing's write (`record`) in the same unit of work.
 */
@Injectable()
export class BookingDeposits {
  constructor(
    private readonly store: BookingStore,
    @Inject(BOOKING_REPOSITORY) private readonly bookings: BookingRepository,
    @Inject(BOOKING_SLOTS) private readonly slots: BookingSlots,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async of(bookingId: string): Promise<DepositFacts | null> {
    const b = (await this.bookings.get(bookingId))?.snapshot();
    const d = b?.deposit;
    if (!b || !d) return null;
    const proofWaiting = b.status === 'deposit_due' && d.proofAt !== null;
    const due = b.status === 'deposit_due' && !proofWaiting;
    return { bookingId: b.id, orgId: b.orgId, customerId: b.customerId, status: b.status, amount: d.amount, dueBy: due ? d.dueBy : null, proofWaiting, paidAt: d.paidAt, latest: d.latest };
  }

  /** The customer's proof: the deadline pauses until the provider decides. */
  proofSubmitted(customerId: string, bookingId: string, record: () => Promise<void>): Promise<void> {
    return this.uow.run(async () => {
      const booking = await this.load(bookingId, (b) => b.customerId === customerId);
      booking.depositProofSubmitted({ actor: { kind: 'customer', userId: customerId }, now: this.clock.now() });
      await this.store.save(booking);
      await record();
    });
  }

  /** The Owner or an Admin confirmed the proof: Deposit due → Booked. */
  confirmed(member: MemberContext, bookingId: string, record: () => Promise<void>): Promise<BookingChange> {
    return this.uow.run(async () => {
      const booking = await this.load(bookingId, (b) => b.orgId === member.orgId);
      booking.confirmDeposit({ actor: { kind: 'member', userId: member.userId, orgId: member.orgId, role: member.role, assigned: false }, now: this.clock.now() });
      await this.store.save(booking);
      await record();
      const b = booking.snapshot();
      return { id: b.id, status: b.status, version: b.version + 1, operatorMemberId: null };
    });
  }

  /** The proof was rejected: due again, or cancelled with its days freed when no time is left. */
  rejected(member: MemberContext, bookingId: string, record: () => Promise<void>): Promise<'due' | 'cancelled'> {
    return this.uow.run(async () => {
      const booking = await this.load(bookingId, (b) => b.orgId === member.orgId);
      const outcome = booking.depositRejected({ now: this.clock.now() });
      await this.store.save(booking);
      if (outcome === 'cancelled') await this.slots.release(bookingId, 'auto_cancelled');
      await record();
      return outcome;
    });
  }

  private async load(bookingId: string, mine: (b: { customerId: string; orgId: string }) => boolean): Promise<Booking> {
    const booking = await this.bookings.get(bookingId);
    if (!booking || !mine(booking.snapshot())) throw new NotFoundError('No such booking');
    return booking;
  }
}
