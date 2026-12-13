import type { Booking, StatusChange } from '../../domain/booking.js';

export const BOOKING_REPOSITORY = Symbol('BookingRepository');

/** The last status change, to name who moved a booking first when a save loses its version check. */
export type LastChange = Pick<StatusChange, 'actorKind' | 'actorId' | 'actorRole' | 'at'>;

/**
 * Bookings with their status history and outbox events, written in one transaction (joining the
 * caller's unit of work when there is one, so a booking and its slot hold commit together).
 */
export interface BookingRepository {
  /** Throws ONGOING_SERVICE when the customer already has one going with this business (the index). */
  create(booking: Booking): Promise<void>;
  /** False when the booking's version moved on since it was loaded; nothing was written. */
  save(booking: Booking): Promise<boolean>;
  /** Writes the booking's pending events to the outbox only (no version bump, no history). */
  announce(booking: Booking): Promise<void>;
  get(id: string): Promise<Booking | null>;
  lastChange(bookingId: string): Promise<LastChange | null>;
  /** The customer's booking or quote still going with this business, if any (one at a time). */
  ongoingFor(customerId: string, orgId: string): Promise<string | null>;
  hasOngoing(customerId: string): Promise<boolean>;
  /** Whether a service has bookings not finished yet (not completed, cancelled or expired). */
  serviceInUse(serviceId: string): Promise<boolean>;
  /** A service's bookings waiting for the provider's answer (Pending, or a reschedule request), oldest first, at most `limit`. */
  awaitingAnswer(serviceId: string, limit: number): Promise<string[]>;
  /** Pending bookings whose auto-cancel time has passed (the safety sweep), oldest start first. */
  pendingPastDeadline(now: Date, limit: number): Promise<string[]>;
  /** Reschedule requests still waiting past their answer time (the safety sweep), oldest first. */
  reschedulesPastAnswer(now: Date, limit: number): Promise<{ bookingId: string; requestId: string }[]>;
}
