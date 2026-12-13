/**
 * Who does each booking's job, for booking's reads (roadmap 6.7), without booking importing
 * dispatch (which imports booking). The dispatch module fills it in.
 */
export interface BookingOperators {
  /** Each booking's operator: the active assignment, else the one that ended with the booking. */
  operatorsOf(bookingIds: readonly string[]): Promise<Map<string, string>>;
  /** The bookings a member has (active) or had when they ended, ended since `since` (My jobs). */
  jobsOf(orgId: string, memberId: string, since: Date): Promise<string[]>;
}

export const BOOKING_OPERATORS = Symbol('BookingOperators');
