/** `provider_orgs.bookings_paused`, written in the caller's transaction (billing's statement change). */
export interface BookingsPauseStore {
  set(orgId: string, paused: boolean): Promise<void>;
}

export const BOOKINGS_PAUSE_STORE = Symbol('BookingsPauseStore');
