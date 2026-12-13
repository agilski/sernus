import type { BusyTime } from '../../domain/availability.js';

/**
 * What already holds members' time: jobs (bookings, Phase 6: each with its job id, member, time
 * and whether it is all-day). Until bookings exist, nothing does. Days off come with the schedule
 * (`ScheduleSource.daysOff`), since the providers module owns them.
 */
export interface TeamCommitments {
  busy(orgIds: readonly string[], from: Date, to: Date): Promise<(BusyTime & { orgId: string })[]>;
}

export const TEAM_COMMITMENTS = Symbol('TeamCommitments');
