import type { BusinessSchedule, ScheduleSource } from '../../src/modules/scheduling/application/ports/schedule-source.js';
import type { TeamCommitments } from '../../src/modules/scheduling/application/ports/team-commitments.port.js';
import type { SlotHoldRepository } from '../../src/modules/scheduling/application/ports/slot-hold.repository.js';
import type { BusyTime } from '../../src/modules/scheduling/domain/availability.js';
import { SlotHold, type SlotHoldProps } from '../../src/modules/scheduling/domain/slot-hold.js';
import type { UnitOfWork } from '../../src/shared/application/unit-of-work.js';
import type { DomainEvent } from '../../src/shared/domain/domain-event.js';

/** Schedules, closed dates and days off the test sets. */
export class InMemoryScheduleSource implements ScheduleSource {
  readonly businesses = new Map<string, BusinessSchedule>();
  readonly closed: { orgId: string; date: string; reason: string | null }[] = [];
  readonly off: { orgId: string; memberId: string; date: string }[] = [];

  async schedulesOf(orgIds: readonly string[]) {
    return orgIds.map((id) => this.businesses.get(id)).filter((b): b is BusinessSchedule => b !== undefined);
  }

  async closedDates(orgIds: readonly string[], from: string, to: string) {
    return this.closed.filter((c) => orgIds.includes(c.orgId) && c.date >= from && c.date <= to);
  }

  async daysOff(orgIds: readonly string[], from: string, to: string) {
    return this.off.filter((o) => orgIds.includes(o.orgId) && o.date >= from && o.date <= to);
  }
}

/** Jobs the test sets. */
export class NoCommitments implements TeamCommitments {
  readonly jobs: (BusyTime & { orgId: string })[] = [];

  async busy(orgIds: readonly string[], from: Date, to: Date) {
    return this.jobs.filter((j) => orgIds.includes(j.orgId) && j.start < to && j.end > from);
  }
}

/** Holds as snapshots; `locks` records which businesses were locked inside a unit of work. */
export class InMemorySlotHolds implements SlotHoldRepository {
  readonly rows: SlotHoldProps[] = [];
  readonly events: DomainEvent[] = [];
  readonly locks: string[] = [];

  async lock(orgId: string) {
    this.locks.push(orgId);
  }

  async active(orgIds: readonly string[], from: Date, to: Date) {
    return this.rows
      .filter((h) => !h.releasedAt && !h.memberId && orgIds.includes(h.orgId) && h.start < to && h.end > from)
      .map((h) => ({ orgId: h.orgId, bookingId: h.bookingId, holdId: h.id, start: h.start, end: h.end, allDay: h.allDay }));
  }

  async assigned(orgIds: readonly string[], from: Date, to: Date) {
    return this.rows
      .filter((h) => !h.releasedAt && h.memberId && orgIds.includes(h.orgId) && h.start < to && h.end > from)
      .map((h) => ({ orgId: h.orgId, jobId: h.bookingId, memberId: h.memberId!, start: h.start, end: h.end, allDay: h.allDay }));
  }

  async saveChange(hold: SlotHold) {
    const p = hold.snapshot();
    const row = this.rows.find((h) => h.id === p.id);
    if (!row || row.releasedAt) return false;
    Object.assign(row, { memberId: p.memberId, start: p.start, end: p.end, allDay: p.allDay });
    return true;
  }

  async activeFor(bookingId: string) {
    const row = this.rows.filter((h) => h.bookingId === bookingId && !h.releasedAt).sort((a, b) => a.start.getTime() - b.start.getTime())[0];
    return row ? SlotHold.restore(row) : null;
  }

  async allActiveFor(bookingId: string) {
    return this.rows
      .filter((h) => h.bookingId === bookingId && !h.releasedAt)
      .sort((a, b) => a.start.getTime() - b.start.getTime())
      .map((row) => SlotHold.restore(row));
  }

  async insert(hold: SlotHold) {
    this.rows.push(hold.snapshot());
    this.events.push(...hold.pullEvents());
  }

  async saveRelease(hold: SlotHold) {
    const p = hold.snapshot();
    const row = this.rows.find((h) => h.id === p.id);
    if (!row || row.releasedAt) return false;
    Object.assign(row, { releasedAt: p.releasedAt, releaseReason: p.releaseReason });
    this.events.push(...hold.pullEvents());
    return true;
  }
}

/** Runs the work and counts units of work (no rollback: tests check what was saved). */
export class FakeUnitOfWork implements UnitOfWork {
  runs = 0;

  async run<T>(work: () => Promise<T>): Promise<T> {
    this.runs += 1;
    return work();
  }
}
