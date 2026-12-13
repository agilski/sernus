import type { Hold, SlotHold } from '../../domain/slot-hold.js';

/** Stored slot holds. Writes join the caller's UnitOfWork, so a hold commits with its booking. */
export interface SlotHoldRepository {
  /** Serialises holds of one business until the unit of work ends (call inside `run`). */
  lock(orgId: string): Promise<void>;
  /** Active holds of these businesses that touch [from, to). */
  active(orgIds: readonly string[], from: Date, to: Date): Promise<(Hold & { orgId: string; bookingId: string })[]>;
  /** The booking's active hold, if any. */
  activeFor(bookingId: string): Promise<SlotHold | null>;
  /** Saves a new hold and its SlotHeld event. */
  insert(hold: SlotHold): Promise<void>;
  /** Saves a release and its SlotReleased event if the hold was still active; false otherwise. */
  saveRelease(hold: SlotHold): Promise<boolean>;
}

export const SLOT_HOLD_REPOSITORY = Symbol('SlotHoldRepository');
