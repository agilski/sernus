/** Team changes that take people away from bookings (scheduling's held slots, roadmap 5.4). */
export interface TeamChange {
  /** Members who would no longer take jobs (removed, role changed, Takes jobs off). */
  withoutMembers?: readonly string[];
  /** New whole days off. */
  daysOff?: readonly { memberId: string; date: string }[];
}

/**
 * Held bookings (scheduling): which of them a team change would leave with nobody to take them.
 * Such changes are refused until the Admin declines or reassigns those bookings (decided 2026-12-13).
 */
export interface HeldBookings {
  strandedBy(orgId: string, change: TeamChange): Promise<string[]>;
}

export const HELD_BOOKINGS = Symbol('HeldBookings');
