import type { OngoingService } from '@sernus/contracts';

/**
 * What other modules may ask about bookings without importing the booking module (which imports
 * them): providers (the profile's View booking), catalog (no deleting a service still in use) and
 * identity (no deleting an account with a service going). The booking module fills it in.
 */
export interface BookingFacts {
  /** The customer's booking or quote still going with this business, if any (one at a time), as the profile shows it. */
  ongoingWith(customerId: string, orgId: string): Promise<OngoingService | null>;
  /** Whether the customer has any booking or quote still going (blocks deleting the account). */
  hasOngoing(customerId: string): Promise<boolean>;
  /** Whether a service has bookings not finished yet (it can't be deleted; the app offers pause). */
  serviceInUse(serviceId: string): Promise<boolean>;
  /** Bookings of a service still waiting for the provider's answer (Pending; later quote and reschedule requests), at most 20: they block pausing it. */
  awaitingAnswer(serviceId: string): Promise<string[]>;
  /** The business's Completed bookings, Standard and Quote: the profile's Jobs done. */
  completedCount(orgId: string): Promise<number>;
}

export const BOOKING_FACTS = Symbol('BookingFacts');
