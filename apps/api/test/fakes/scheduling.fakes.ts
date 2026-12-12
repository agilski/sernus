import type { BusinessSchedule, ScheduleSource } from '../../src/modules/scheduling/application/ports/schedule-source.js';
import type { TeamCommitments } from '../../src/modules/scheduling/application/ports/team-commitments.port.js';
import type { BusyTime } from '../../src/modules/scheduling/domain/availability.js';

/** Schedules and closed dates the test sets. */
export class InMemoryScheduleSource implements ScheduleSource {
  readonly businesses = new Map<string, BusinessSchedule>();
  readonly closed: { orgId: string; date: string; reason: string | null }[] = [];

  async schedulesOf(orgIds: readonly string[]) {
    return orgIds.map((id) => this.businesses.get(id)).filter((b): b is BusinessSchedule => b !== undefined);
  }

  async closedDates(orgIds: readonly string[], from: string, to: string) {
    return this.closed.filter((c) => orgIds.includes(c.orgId) && c.date >= from && c.date <= to);
  }
}

/** Jobs and days off the test sets. */
export class NoCommitments implements TeamCommitments {
  readonly jobs: (BusyTime & { orgId: string })[] = [];
  readonly off: { orgId: string; memberId: string; date: string }[] = [];

  async busy(orgIds: readonly string[], from: Date, to: Date) {
    return this.jobs.filter((j) => orgIds.includes(j.orgId) && j.start < to && j.end > from);
  }

  async daysOff(orgIds: readonly string[], from: string, to: string) {
    return this.off.filter((o) => orgIds.includes(o.orgId) && o.date >= from && o.date <= to);
  }
}
