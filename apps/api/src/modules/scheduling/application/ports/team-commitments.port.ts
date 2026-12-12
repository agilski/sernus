import type { BusyTime } from '../../domain/availability.js';

/**
 * What already holds members' time: jobs (bookings, Phase 6; 5.2 adds the travel gap) and whole
 * days off (5.3). Until those exist, nothing does.
 */
export interface TeamCommitments {
  busy(orgIds: readonly string[], from: Date, to: Date): Promise<(BusyTime & { orgId: string })[]>;
  daysOff(orgIds: readonly string[], from: string, to: string): Promise<{ orgId: string; memberId: string; date: string }[]>;
}

export const TEAM_COMMITMENTS = Symbol('TeamCommitments');
