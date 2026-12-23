import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { UNIT_OF_WORK, type UnitOfWork } from '../../../shared/application/unit-of-work.js';
import { ForbiddenError } from '../../../shared/domain/errors.js';
import { BookingStore } from './booking-store.js';
import { BOOKING_REPOSITORY, type BookingRepository } from './ports/booking.repository.js';
import { BOOKING_CUSTOMERS, BOOKING_SLOTS, type BookingCustomers, type BookingSlots } from './ports/booking-sources.port.js';

/** A banned customer (13.3) takes on no new work: no booking, quote request, quote accepted or deposit proof. */
export async function assertCustomerNotBanned(customers: BookingCustomers, customerId: string): Promise<void> {
  if (await customers.isBanned(customerId)) throw new ForbiddenError('This account can’t make bookings', 'CUSTOMER_BANNED');
}

/**
 * Sernus banned a customer (13.3, `CustomerBanned`): their unconfirmed work is cancelled (system) and the
 * time it held freed, each booking in its own unit of work; the providers are told it was a ban
 * (notifications). Booked work goes ahead. Nothing happens once unbanned (a late event). A booking
 * that moved meanwhile throws a conflict, so the handler retries; ones already cancelled are skipped.
 */
@Injectable()
export class CancelForBanUseCase {
  constructor(
    private readonly store: BookingStore,
    @Inject(BOOKING_REPOSITORY) private readonly bookings: BookingRepository,
    @Inject(BOOKING_CUSTOMERS) private readonly customers: BookingCustomers,
    @Inject(BOOKING_SLOTS) private readonly slots: BookingSlots,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** How many were cancelled. */
  async execute(customerId: string): Promise<number> {
    if (!(await this.customers.isBanned(customerId))) return 0;
    let cancelled = 0;
    for (const bookingId of await this.bookings.unconfirmedOfCustomer(customerId)) {
      const done = await this.uow.run(async () => {
        const booking = await this.bookings.get(bookingId);
        if (!booking?.cancelForBan({ now: this.clock.now() })) return false;
        await this.store.save(booking);
        await this.slots.release(bookingId, 'cancelled');
        return true;
      });
      if (done) cancelled += 1;
    }
    return cancelled;
  }
}
