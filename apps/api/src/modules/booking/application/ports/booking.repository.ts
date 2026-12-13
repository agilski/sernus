import type { Booking, StatusChange } from '../../domain/booking.js';

export const BOOKING_REPOSITORY = Symbol('BookingRepository');

/** The last status change, to name who moved a booking first when a save loses its version check. */
export type LastChange = Pick<StatusChange, 'actorKind' | 'actorId' | 'actorRole' | 'at'>;

/**
 * Bookings with their status history and outbox events, written in one transaction (joining the
 * caller's unit of work when there is one, so a booking and its slot hold commit together).
 */
export interface BookingRepository {
  create(booking: Booking): Promise<void>;
  /** False when the booking's version moved on since it was loaded; nothing was written. */
  save(booking: Booking): Promise<boolean>;
  get(id: string): Promise<Booking | null>;
  lastChange(bookingId: string): Promise<LastChange | null>;
}
