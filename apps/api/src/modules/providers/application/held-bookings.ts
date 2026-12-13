import { RuleViolationError } from '../../../shared/domain/errors.js';
import type { HeldBookings, TeamChange } from './ports/held-bookings.port.js';

/** Refuses a team change that would leave held bookings with nobody (decided 2026-12-13). */
export const assertNoneStranded = async (held: HeldBookings, orgId: string, change: TeamChange): Promise<void> => {
  const bookingIds = await held.strandedBy(orgId, change);
  if (bookingIds.length > 0) {
    throw new RuleViolationError('BOOKINGS_NEED_MEMBER', 'Bookings waiting for this person would have nobody to take them; decline or reassign them first', { bookingIds });
  }
};
