import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { UNIT_OF_WORK, type UnitOfWork } from '../../../shared/application/unit-of-work.js';
import { RuleViolationError } from '../../../shared/domain/errors.js';
import { BookingStore } from './booking-store.js';
import { BOOKING_REPOSITORY, type BookingRepository } from './ports/booking.repository.js';
import { BOOKING_PROVIDERS, BOOKING_SLOTS, type BookingProviders, type BookingSlots } from './ports/booking-sources.port.js';

/** While suspended (13.3) a business takes on no new work: no confirming, no quotes, no quote accepted. */
export async function assertNotSuspended(providers: BookingProviders, orgId: string): Promise<void> {
  if (await providers.isSuspended(orgId)) throw new RuleViolationError('PROVIDER_SUSPENDED', 'Sernus suspended this business: it takes no new bookings for now');
}

/**
 * Sernus suspended a business (13.3, `ProviderSuspended`): its unconfirmed work is cancelled (system) and
 * the time it held freed, each booking in its own unit of work; customers are told (notifications).
 * Confirmed bookings go ahead. Nothing happens once it is reinstated (a late event). A booking that
 * moved meanwhile throws a conflict, so the handler retries; ones already cancelled are skipped.
 */
@Injectable()
export class CancelForSuspensionUseCase {
  constructor(
    private readonly store: BookingStore,
    @Inject(BOOKING_REPOSITORY) private readonly bookings: BookingRepository,
    @Inject(BOOKING_PROVIDERS) private readonly providers: BookingProviders,
    @Inject(BOOKING_SLOTS) private readonly slots: BookingSlots,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** How many were cancelled. */
  async execute(orgId: string): Promise<number> {
    if (!(await this.providers.isSuspended(orgId))) return 0;
    let cancelled = 0;
    for (const bookingId of await this.bookings.unconfirmedOf(orgId)) {
      const done = await this.uow.run(async () => {
        const booking = await this.bookings.get(bookingId);
        if (!booking?.cancelForSuspension({ now: this.clock.now() })) return false;
        await this.store.save(booking);
        await this.slots.release(bookingId, 'cancelled');
        return true;
      });
      if (done) cancelled += 1;
    }
    return cancelled;
  }
}
