import { Injectable } from '@nestjs/common';
import type { WeeklyHours } from '../../domain/availability.js';

/** A business's standing schedule. */
export interface BusinessSchedule {
  orgId: string;
  /** IANA zone of its hours and closed dates. */
  timeZone: string;
  hours: WeeklyHours[];
  /** Active members who take jobs (every Operator; the Owner and Admins who switched it on). */
  jobTakers: string[];
}

export interface ScheduleSource {
  /** The schedules of these businesses that exist, in no particular order. */
  schedulesOf(orgIds: readonly string[]): Promise<BusinessSchedule[]>;
  /** Their closed dates from `from` to `to` (inclusive, `YYYY-MM-DD`). */
  closedDates(orgIds: readonly string[], from: string, to: string): Promise<{ orgId: string; date: string; reason: string | null }[]>;
  /** Approved, not cancelled days off of their members from `from` to `to` (inclusive). */
  daysOff(orgIds: readonly string[], from: string, to: string): Promise<{ orgId: string; memberId: string; date: string }[]>;
}

/**
 * Filled in by the providers module (which owns hours, closed dates, members and days off, and depends on
 * scheduling for availability) in `onModuleInit`: `sources.use(source)`. Keeps the dependency one way.
 */
@Injectable()
export class ScheduleSources implements ScheduleSource {
  #source: ScheduleSource | null = null;

  use(source: ScheduleSource): void {
    if (this.#source) throw new Error('A schedule source is already registered');
    this.#source = source;
  }

  private get source(): ScheduleSource {
    if (!this.#source) throw new Error('No schedule source registered (the providers module registers one)');
    return this.#source;
  }

  schedulesOf(orgIds: readonly string[]) {
    return this.source.schedulesOf(orgIds);
  }

  closedDates(orgIds: readonly string[], from: string, to: string) {
    return this.source.closedDates(orgIds, from, to);
  }

  daysOff(orgIds: readonly string[], from: string, to: string) {
    return this.source.daysOff(orgIds, from, to);
  }
}
