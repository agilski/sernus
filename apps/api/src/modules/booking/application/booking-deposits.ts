import { Inject, Injectable } from '@nestjs/common';
import { assertCustomerNotBanned } from './customer-ban.js';
import type { BookingChange, BookingStatus, CancelWithRefundRequest, RefundAskedBy } from '@sernus/contracts';
import type { MemberContext } from '../../../shared/application/access/provider-policy.js';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { UNIT_OF_WORK, type UnitOfWork } from '../../../shared/application/unit-of-work.js';
import { NotFoundError } from '../../../shared/domain/errors.js';
import type { Booking } from '../domain/booking.js';
import { BookingStore } from './booking-store.js';
import { BOOKING_REPOSITORY, type BookingRepository } from './ports/booking.repository.js';
import { BOOKING_CUSTOMERS, BOOKING_PROVIDERS, BOOKING_SLOTS, type BookingCustomers, type BookingProviders, type BookingSlots } from './ports/booking-sources.port.js';
import { assertNotSuspended } from './provider-suspension.js';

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

/** What billing opens when a quote is cancelled after its deposit (12.5). */
export interface RefundToOpen {
  bookingId: string;
  orgId: string;
  customerId: string;
  deposit: number;
  amount: number;
  askedBy: RefundAskedBy;
  reason: string;
  by: string;
  now: Date;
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
    @Inject(BOOKING_PROVIDERS) private readonly providers: BookingProviders,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(BOOKING_CUSTOMERS) private readonly customers: BookingCustomers,
  ) {}

  async of(bookingId: string): Promise<DepositFacts | null> {
    const b = (await this.bookings.get(bookingId))?.snapshot();
    const d = b?.deposit;
    if (!b || !d) return null;
    const proofWaiting = b.status === 'deposit_due' && d.proofAt !== null;
    const due = b.status === 'deposit_due' && !proofWaiting;
    return { bookingId: b.id, orgId: b.orgId, customerId: b.customerId, status: b.status, amount: d.amount, dueBy: due ? d.dueBy : null, proofWaiting, paidAt: d.paidAt, latest: d.latest };
  }

  /** The customer's proof: the deadline pauses until the provider decides. None while the business is suspended or the customer banned (13.3). */
  proofSubmitted(customerId: string, bookingId: string, record: () => Promise<void>): Promise<void> {
    return this.uow.run(async () => {
      const booking = await this.load(bookingId, (b) => b.customerId === customerId);
      await assertNotSuspended(this.providers, booking.snapshot().orgId);
      await assertCustomerNotBanned(this.customers, customerId);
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

  /**
   * The proof was rejected: due again, or cancelled with its days freed when no time is left. While
   * the business is suspended (13.3) it is cancelled, so the customer can't pay a suspended business again.
   */
  rejected(member: MemberContext, bookingId: string, record: () => Promise<void>): Promise<'due' | 'cancelled'> {
    return this.uow.run(async () => {
      const booking = await this.load(bookingId, (b) => b.orgId === member.orgId);
      const suspended = await this.providers.isSuspended(member.orgId);
      const outcome = booking.depositRejected({ now: this.clock.now(), suspended });
      await this.store.save(booking);
      if (outcome === 'cancelled') await this.slots.release(bookingId, suspended ? 'cancelled' : 'auto_cancelled');
      await record();
      return outcome;
    });
  }

  /**
   * Cancel after the deposit (12.5): the Owner or an Admin, at the version they saw. The days are
   * freed and billing opens the refund (`open`) in the same unit of work.
   */
  cancelWithRefund(member: MemberContext, bookingId: string, body: CancelWithRefundRequest, open: (refund: RefundToOpen) => Promise<void>): Promise<BookingChange> {
    return this.uow.run(async () => {
      const booking = await this.store.forChange(bookingId, member.orgId, body.version);
      const now = this.clock.now();
      const refund = 'refund' in body ? body.refund : null;
      const { amount, deposit } = booking.cancelWithRefund({
        actor: { kind: 'member', userId: member.userId, orgId: member.orgId, role: member.role, assigned: false },
        now,
        askedBy: body.askedBy,
        refund,
        reason: body.reason,
      });
      await this.store.save(booking);
      await this.slots.release(bookingId, 'cancelled');
      const b = booking.snapshot();
      await open({ bookingId: b.id, orgId: b.orgId, customerId: b.customerId, deposit, amount, askedBy: body.askedBy, reason: body.reason.trim(), by: member.userId, now });
      return { id: b.id, status: b.status, version: b.version + 1, operatorMemberId: null };
    });
  }

  private async load(bookingId: string, mine: (b: { customerId: string; orgId: string }) => boolean): Promise<Booking> {
    const booking = await this.bookings.get(bookingId);
    if (!booking || !mine(booking.snapshot())) throw new NotFoundError('No such booking');
    return booking;
  }
}
