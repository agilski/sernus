import type { BusyTime } from '../domain/availability.js';
import type { SlotHoldRepository } from './ports/slot-hold.repository.js';
import type { TeamCommitments } from './ports/team-commitments.port.js';

/** Everything holding members' time: bookings assigned to them (assigned holds) and any other commitments. */
export const busyTimes = async (
  commitments: TeamCommitments,
  holds: SlotHoldRepository,
  orgIds: readonly string[],
  from: Date,
  to: Date,
): Promise<(BusyTime & { orgId: string })[]> => {
  const [other, assigned] = await Promise.all([commitments.busy(orgIds, from, to), holds.assigned(orgIds, from, to)]);
  return [...other, ...assigned];
};
