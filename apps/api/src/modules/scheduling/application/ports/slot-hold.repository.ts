import type { BusyTime } from '../../domain/availability.js';
import type { Hold, SlotHold } from '../../domain/slot-hold.js';

/** Stored slot holds. Writes join the caller's UnitOfWork, so a hold commits with its booking. */
export interface SlotHoldRepository {
  /** Serialises holds of one business until the unit of work ends (call inside `run`). */
  lock(orgId: string): Promise<void>;
  /** Active holds with nobody assigned yet, of these businesses, that touch [from, to): each takes any one member. */
  active(orgIds: readonly string[], from: Date, to: Date): Promise<(Hold & { orgId: string; bookingId: string })[]>;
  /** Active holds assigned to a member, as that member's jobs (`jobId` = the booking id). */
  assigned(orgIds: readonly string[], from: Date, to: Date): Promise<(BusyTime & { orgId: string })[]>;
  /** The booking's active hold, if any (a quote's first day). */
  activeFor(bookingId: string): Promise<SlotHold | null>;
  /** Every active hold of the booking (a quote holds one per day), by start. */
  allActiveFor(bookingId: string): Promise<SlotHold[]>;
  /** Saves a new hold and its SlotHeld event. */
  insert(hold: SlotHold): Promise<void>;
  /** Saves who the hold is assigned to; false when it was released meanwhile. */
  saveChange(hold: SlotHold): Promise<boolean>;
  /** Saves a release and its SlotReleased event if the hold was still active; false otherwise. */
  saveRelease(hold: SlotHold): Promise<boolean>;
}

export const SLOT_HOLD_REPOSITORY = Symbol('SlotHoldRepository');
