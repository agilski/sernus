import type { DayOffStatus } from '@sernus/contracts';
import type { DayOffRepository } from '../../src/modules/providers/application/ports/day-off.repository.js';
import type { HeldBookings, TeamChange } from '../../src/modules/providers/application/ports/held-bookings.port.js';
import type { MemberJob, MemberJobs } from '../../src/modules/providers/application/ports/member-jobs.port.js';
import { DayOffRequest, type DayOffActivity, type DayOffRequestProps } from '../../src/modules/providers/domain/day-off-request.js';
import type { DomainEvent } from '../../src/shared/domain/domain-event.js';
import { localDate } from '../../src/shared/domain/zoned-time.js';

/** Requests as snapshots, with the held-date rule of the partial unique index. */
export class InMemoryDaysOff implements DayOffRepository {
  readonly rows = new Map<string, DayOffRequestProps>();
  readonly events: DomainEvent[] = [];
  readonly activity: DayOffActivity[] = [];

  async create(request: DayOffRequest) {
    const p = request.snapshot();
    const held = new Set([...this.rows.values()].filter((r) => r.memberId === p.memberId).flatMap((r) => r.days.filter((d) => d.cancelledAt === null).map((d) => d.date)));
    if (p.days.some((d) => d.cancelledAt === null && held.has(d.date))) return 'date_taken' as const;
    this.rows.set(p.id, p);
    this.record(request);
    return 'saved' as const;
  }

  async save(request: DayOffRequest) {
    const p = request.snapshot();
    if (this.rows.get(p.id)?.version !== p.version) return false;
    this.rows.set(p.id, { ...p, version: p.version + 1 });
    this.record(request);
    return true;
  }

  async get(orgId: string, id: string) {
    const p = this.rows.get(id);
    return p && p.orgId === orgId ? DayOffRequest.restore(p) : null;
  }

  async list(orgId: string, filter: { memberIds: readonly string[]; status?: DayOffStatus }) {
    return [...this.rows.values()]
      .filter((p) => p.orgId === orgId && filter.memberIds.includes(p.memberId) && (!filter.status || p.status === filter.status))
      .toSorted((a, b) => b.requestedAt.getTime() - a.requestedAt.getTime() || b.id.localeCompare(a.id))
      .map((p) => DayOffRequest.restore(p));
  }

  async onLeave(orgId: string, date: string) {
    return [...this.rows.values()]
      .filter((p) => p.orgId === orgId && p.status === 'approved' && p.days.some((d) => d.date === date && d.cancelledAt === null))
      .map((p) => p.memberId);
  }

  private record(request: DayOffRequest) {
    this.events.push(...request.pullEvents());
    this.activity.push(...request.pullActivity());
  }
}

/** Jobs the test sets. */
export class FakeMemberJobs implements MemberJobs {
  readonly jobs: (MemberJob & { orgId: string })[] = [];

  async datesWithJobs(orgId: string, memberId: string, dates: readonly string[], timeZone: string) {
    const mine = this.jobs.filter((j) => j.orgId === orgId && j.memberId === memberId);
    return dates.filter((d) => mine.some((j) => localDate(j.start, timeZone) <= d && localDate(new Date(j.end.getTime() - 1), timeZone) >= d));
  }

  async jobsOn(orgId: string, memberIds: readonly string[], date: string, timeZone: string) {
    return this.jobs
      .filter((j) => j.orgId === orgId && memberIds.includes(j.memberId) && localDate(j.start, timeZone) <= date && localDate(new Date(j.end.getTime() - 1), timeZone) >= date)
      .toSorted((a, b) => a.start.getTime() - b.start.getTime());
  }
}

/** Says which bookings a change strands: `stranding` decides; every change asked is kept. */
export class FakeHeldBookings implements HeldBookings {
  readonly asked: { orgId: string; change: TeamChange }[] = [];
  stranding: (change: TeamChange) => string[] = () => [];

  async strandedBy(orgId: string, change: TeamChange) {
    this.asked.push({ orgId, change });
    return this.stranding(change);
  }
}
