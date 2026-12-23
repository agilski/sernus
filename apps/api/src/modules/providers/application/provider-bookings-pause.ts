import { Inject, Injectable } from '@nestjs/common';
import { BOOKINGS_PAUSE_STORE, type BookingsPauseStore } from './ports/bookings-pause.port.js';

/**
 * Exported for billing (13.2): an admin fee statement unpaid 7 days past its due date pauses the
 * business's bookings (hidden from search, no new bookings or quote requests; ongoing ones go on),
 * cleared when no statement keeps it paused. Billing decides; this only stores it, in billing's
 * transaction. Not part of the business's own edits (no version bump).
 */
@Injectable()
export class ProviderBookingsPause {
  constructor(@Inject(BOOKINGS_PAUSE_STORE) private readonly store: BookingsPauseStore) {}

  set(orgId: string, paused: boolean): Promise<void> {
    return this.store.set(orgId, paused);
  }
}
