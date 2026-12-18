import { Inject, Injectable } from '@nestjs/common';
import { UNIT_OF_WORK, type UnitOfWork } from '../../../shared/application/unit-of-work.js';
import { ConflictError, NotFoundError } from '../../../shared/domain/errors.js';
import { Booking, type NewBooking, type NewQuoteRequest } from '../domain/booking.js';
import { bookingReference, referenceMonth } from '../domain/booking-reference.js';
import { BOOKING_REPOSITORY, type BookingRepository } from './ports/booking.repository.js';
import {
  ADMIN_FEE_POLICY,
  BOOKING_ACCOUNT_NAMES,
  REFERENCE_COUNTER,
  type AccountNames,
  type AdminFeePolicy,
  type ReferenceCounter,
} from './ports/booking-support.port.js';

/** Creating and saving bookings for the booking use cases: references, fee snapshot, conflicts. */
@Injectable()
export class BookingStore {
  constructor(
    @Inject(BOOKING_REPOSITORY) private readonly bookings: BookingRepository,
    @Inject(ADMIN_FEE_POLICY) private readonly adminFee: AdminFeePolicy,
    @Inject(REFERENCE_COUNTER) private readonly counter: ReferenceCounter,
    @Inject(BOOKING_ACCOUNT_NAMES) private readonly names: AccountNames,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
  ) {}

  /**
   * A new Pending booking with the month's next `SRN-YYMM-NNNN` reference and today's admin fee.
   * The number and the booking commit together (joining the caller's unit of work, if any).
   */
  create(input: Omit<NewBooking, 'referenceNo' | 'adminFee'>): Promise<Booking> {
    return this.uow.run(async () => {
      const month = referenceMonth(input.now);
      const booking = Booking.create({ ...input, adminFee: this.adminFee.current(), referenceNo: bookingReference(month, await this.counter.next(month)) });
      await this.bookings.create(booking);
      return booking;
    });
  }

  /** A new quote request (12.1), numbered and fee-snapshotted like a booking. */
  requestQuote(input: Omit<NewQuoteRequest, 'referenceNo' | 'adminFee'>): Promise<Booking> {
    return this.uow.run(async () => {
      const month = referenceMonth(input.now);
      const booking = Booking.requestQuote({ ...input, adminFee: this.adminFee.current(), referenceNo: bookingReference(month, await this.counter.next(month)) });
      await this.bookings.create(booking);
      return booking;
    });
  }

  /** Publishes the booking's events (a reminder) without changing it: no version, no history. */
  announce(booking: Booking): Promise<void> {
    return this.bookings.announce(booking);
  }

  /** Saves a change; a lost version check is a 409 naming who changed the booking first. */
  async save(booking: Booking): Promise<void> {
    if (await this.bookings.save(booking)) return;
    throw await this.conflict(booking.snapshot().id);
  }

  /**
   * A booking of this business for a change its screen asked for: not found for anyone else's
   * (no hint it exists), 409 when the screen showed an older version.
   */
  async forChange(bookingId: string, orgId: string, seenVersion: number): Promise<Booking> {
    const booking = await this.bookings.get(bookingId);
    if (!booking || booking.snapshot().orgId !== orgId) throw new NotFoundError('No such booking');
    if (booking.snapshot().version !== seenVersion) throw await this.conflict(bookingId);
    return booking;
  }

  /** The customer's own booking for a change: not found for anyone else's, 409 for an older version. */
  async forCustomerChange(bookingId: string, customerId: string, seenVersion: number): Promise<Booking> {
    const booking = await this.bookings.get(bookingId);
    if (!booking || booking.snapshot().customerId !== customerId) throw new NotFoundError('No such booking');
    if (booking.snapshot().version !== seenVersion) throw await this.conflict(bookingId);
    return booking;
  }

  /** "This booking was just updated", naming who changed it last when known. */
  private async conflict(bookingId: string): Promise<ConflictError> {
    const last = await this.bookings.lastChange(bookingId);
    const name = last?.actorId ? ((await this.names.namesOf([last.actorId])).get(last.actorId) ?? null) : null;
    return new ConflictError('This booking was just updated', name ? { name } : undefined);
  }
}
