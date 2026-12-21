import { Inject, Injectable } from '@nestjs/common';
import { BOOKING_HORIZON_DAYS, LABEL_DAYS, TIME_OF_DAY_MINUTES, type AvailabilityDay, type JobCandidate, type ProviderAvailability, type TimeOfDayFilter } from '@sernus/contracts';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { addDays, localDate, minuteOfDay, utcAt, weekdayOf } from '../../../shared/domain/zoned-time.js';
import { availableDays, groupBy, type BusyTime } from '../domain/availability.js';
import { conflictsOf, otherJobsOnDays, strandedHolds, type Proposed } from '../domain/member-availability.js';
import { ScheduleSources, type BusinessSchedule } from './ports/schedule-source.js';
import { busyTimes } from './busy-times.js';
import { SLOT_HOLD_REPOSITORY, type SlotHoldRepository } from './ports/slot-hold.repository.js';
import { TEAM_COMMITMENTS, type TeamCommitments } from './ports/team-commitments.port.js';

/** The When filter, resolved on each business's own calendar. */
export type When = { kind: 'today' } | { kind: 'tomorrow' } | { kind: 'weekend' } | { kind: 'date'; date: string };

/** What a card and the profile show about availability. */
export interface AvailabilitySummary {
  /** The first free slot in the next 7 days; null shows "Full this week". */
  nextFreeSlot: string | null;
  /** Today's hours, null when it doesn't open today (or it's a closed date). */
  openToday: { opens: string; closes: string } | null;
  openNow: boolean;
  /** Free slots in the asked window (the When days, else the next 7) and time of day. */
  window: { count: number; first: string | null };
}

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

/**
 * The dates a When filter means for a business whose today is `today`, kept within the booking
 * horizon: dates outside it have no slots, and a far date must not widen what gets computed.
 */
const datesOf = (when: When | undefined, today: string): string[] => {
  const last = addDays(today, BOOKING_HORIZON_DAYS - 1);
  return askedDates(when, today).filter((d) => d >= today && d <= last);
};

const askedDates = (when: When | undefined, today: string): string[] => {
  if (!when) return Array.from({ length: LABEL_DAYS }, (_, i) => addDays(today, i));
  if (when.kind === 'today') return [today];
  if (when.kind === 'tomorrow') return [addDays(today, 1)];
  if (when.kind === 'date') return [when.date];
  const weekday = weekdayOf(today);
  if (weekday === 7) return [today];
  const saturday = addDays(today, 6 - weekday);
  return [saturday, addDays(saturday, 1)];
};

/**
 * Free slots for customers (exported by SchedulingModule): the booking form's pickers, and the
 * availability on search cards and the profile. Hours, closed dates and who takes jobs come from
 * the providers module (`ScheduleSources`, days off included); jobs from `TeamCommitments`;
 * bookings' slot holds (5.4) from the hold repository.
 */
@Injectable()
export class AvailabilityService {
  constructor(
    private readonly sources: ScheduleSources,
    @Inject(TEAM_COMMITMENTS) private readonly commitments: TeamCommitments,
    @Inject(SLOT_HOLD_REPOSITORY) private readonly holds: SlotHoldRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** One business's days from `from` (default: its today); null for a business it doesn't know. */
  async daysFor(orgId: string, query: { from?: string; days: number; hours?: number }): Promise<ProviderAvailability | null> {
    const [schedule] = await this.sources.schedulesOf([orgId]);
    if (!schedule) return null;
    const now = this.clock.now();
    const from = query.from ?? localDate(now, schedule.timeZone);
    const [days] = await this.compute([schedule], () => ({ from, days: Math.min(query.days, BOOKING_HORIZON_DAYS) }), now, query.hours);
    return { timeZone: schedule.timeZone, days: days ?? [] };
  }

  /** A day's opening and closing (UTC) for a full-day booking; null when it has no hours, is closed or unknown. */
  async openingOn(orgId: string, date: string): Promise<{ opens: Date; closes: Date } | null> {
    const [schedule] = await this.sources.schedulesOf([orgId]);
    if (!schedule) return null;
    const hours = schedule.hours.find((h) => h.weekday === weekdayOf(date));
    if (!hours) return null;
    if ((await this.sources.closedDates([orgId], date, date)).length > 0) return null;
    return { opens: utcAt(date, hours.opensMinute, schedule.timeZone), closes: utcAt(date, hours.closesMinute, schedule.timeZone) };
  }

  /** The business's local date of a time (a full-day booking's day); null for a business it doesn't know. */
  async dateOf(orgId: string, at: Date): Promise<string | null> {
    const [schedule] = await this.sources.schedulesOf([orgId]);
    return schedule ? localDate(at, schedule.timeZone) : null;
  }

  /**
   * The assign pickers (assign operator, assign PIC, replacement; called by dispatch): everyone who
   * takes jobs, in the source's order, with why they can't take this job and how many other jobs
   * they have those days (the busy warning). Null for a business it doesn't know.
   */
  async candidates(orgId: string, job: Proposed): Promise<JobCandidate[] | null> {
    const [schedule] = await this.sources.schedulesOf([orgId]);
    if (!schedule) return null;
    const { timeZone } = schedule;
    const day = 86_400_000;
    const [busy, daysOff] = await Promise.all([
      busyTimes(this.commitments, this.holds, [orgId], new Date(job.start.getTime() - day), new Date(job.end.getTime() + day)),
      this.sources.daysOff([orgId], localDate(job.start, timeZone), localDate(new Date(job.end.getTime() - 1), timeZone)),
    ]);
    const commitments = { busy, daysOff };
    return schedule.jobTakers.map((memberId) => {
      const conflicts = conflictsOf(memberId, job, commitments, timeZone);
      return { memberId, available: conflicts.length === 0, conflicts, otherJobsThatDay: otherJobsOnDays(memberId, job, commitments, timeZone) };
    });
  }

  /**
   * The PIC picker (12.4): everyone who takes jobs against a quote job's days still to come, with
   * the days that clash and why (the job's own days never count against whoever has it) and the
   * most other jobs on any of those days. Null when the booking holds no days or the business is unknown.
   */
  async dayCandidates(orgId: string, bookingId: string): Promise<(JobCandidate & { conflictDates: string[] })[] | null> {
    const [schedule] = await this.sources.schedulesOf([orgId]);
    const held = (await this.holds.allActiveFor(bookingId)).map((h) => h.snapshot()).filter((h) => h.orgId === orgId);
    if (!schedule || held.length === 0) return null;
    const now = this.clock.now();
    const days = held.filter((h) => h.end > now);
    const { timeZone } = schedule;
    const day = 86_400_000;
    const first = days[0];
    const last = days.at(-1);
    const [busy, daysOff] = first && last
      ? await Promise.all([
          busyTimes(this.commitments, this.holds, [orgId], new Date(first.start.getTime() - day), new Date(last.end.getTime() + day)),
          this.sources.daysOff([orgId], localDate(first.start, timeZone), localDate(new Date(last.end.getTime() - 1), timeZone)),
        ])
      : [[], []];
    // conflictsOf and otherJobsOnDays never count the job's own days against whoever has it.
    const commitments = { busy, daysOff };
    return schedule.jobTakers.map((memberId) => {
      const conflicts = new Set<JobCandidate['conflicts'][number]>();
      const conflictDates: string[] = [];
      let otherJobsThatDay = 0;
      for (const d of days) {
        const job = { start: d.start, end: d.end, allDay: d.allDay, jobId: bookingId };
        const found = conflictsOf(memberId, job, commitments, timeZone);
        if (found.length > 0) {
          found.forEach((c) => conflicts.add(c));
          conflictDates.push(localDate(d.start, timeZone));
        }
        otherJobsThatDay = Math.max(otherJobsThatDay, otherJobsOnDays(memberId, job, commitments, timeZone));
      }
      return { memberId, available: conflictDates.length === 0, conflicts: [...conflicts], conflictDates, otherJobsThatDay };
    });
  }

  /**
   * The held bookings a team change would leave with nobody to take them (decided 2026-12-13:
   * such changes are refused): members no longer taking jobs (removed, role changed, Takes jobs
   * off) or new days off. Only holds still to come count; empty for a business it doesn't know.
   */
  async strandedBy(orgId: string, change: { withoutMembers?: readonly string[]; daysOff?: readonly { memberId: string; date: string }[] }): Promise<string[]> {
    const [schedule] = await this.sources.schedulesOf([orgId]);
    if (!schedule) return [];
    const now = this.clock.now();
    const until = new Date(now.getTime() + (BOOKING_HORIZON_DAYS + 2) * 86_400_000);
    const held = await this.holds.active([orgId], now, until);
    if (held.length === 0) return [];
    const { timeZone } = schedule;
    const from = addDays(localDate(now, timeZone), -1);
    const to = addDays(localDate(until, timeZone), 1);
    const [busy, daysOff] = await Promise.all([
      busyTimes(this.commitments, this.holds, [orgId], new Date(now.getTime() - 86_400_000), until),
      this.sources.daysOff([orgId], from, to),
    ]);
    const without = new Set(change.withoutMembers ?? []);
    const before = { members: schedule.jobTakers, commitments: { busy, daysOff } };
    const after = { members: schedule.jobTakers.filter((m) => !without.has(m)), commitments: { busy, daysOff: [...daysOff, ...(change.daysOff ?? [])] } };
    return strandedHolds(before, after, held, timeZone).map((h) => h.bookingId);
  }

  /** The team schedule and days off (providers' MemberJobs): these members' jobs touching `date`, by start. */
  async jobsOn(orgId: string, memberIds: readonly string[], date: string, timeZone: string): Promise<BusyTime[]> {
    const from = utcAt(date, 0, timeZone);
    const to = utcAt(addDays(date, 1), 0, timeZone);
    const wanted = new Set(memberIds);
    return (await busyTimes(this.commitments, this.holds, [orgId], from, to))
      .filter((j) => wanted.has(j.memberId))
      .sort((a, b) => a.start.getTime() - b.start.getTime())
      .map(({ jobId, memberId, start, end, allDay }) => ({ jobId, memberId, start, end, allDay }));
  }

  /** The dates among `dates` on which the member has a job (a day with a job can't be taken off). */
  async datesWithJobs(orgId: string, memberId: string, dates: readonly string[], timeZone: string): Promise<string[]> {
    if (dates.length === 0) return [];
    const sorted = [...dates].sort();
    const jobs = (await busyTimes(this.commitments, this.holds, [orgId], utcAt(sorted[0]!, 0, timeZone), utcAt(addDays(sorted.at(-1)!, 1), 0, timeZone))).filter((j) => j.memberId === memberId);
    return dates.filter((date) => {
      const from = utcAt(date, 0, timeZone).getTime();
      const to = utcAt(addDays(date, 1), 0, timeZone).getTime();
      return jobs.some((j) => j.start.getTime() < to && j.end.getTime() > from);
    });
  }

  /** Summaries for many businesses at once (one page of search), by org id. */
  async summaries(orgIds: readonly string[], filter: { when?: When; timeOfDay?: TimeOfDayFilter }): Promise<Map<string, AvailabilitySummary>> {
    const schedules = await this.sources.schedulesOf(orgIds);
    const now = this.clock.now();
    const windows = new Map(schedules.map((s) => [s.orgId, datesOf(filter.when, localDate(now, s.timeZone))]));
    const span = (s: BusinessSchedule) => {
      const today = localDate(now, s.timeZone);
      const dates = [...windows.get(s.orgId)!, today, addDays(today, LABEL_DAYS - 1)].sort();
      const from = dates[0]!;
      const to = dates[dates.length - 1]!;
      return { from, days: Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1 };
    };
    const computed = await this.compute(schedules, span, now);
    const [low, high] = filter.timeOfDay ? TIME_OF_DAY_MINUTES[filter.timeOfDay] : [0, 24 * 60];

    return new Map(
      schedules.map((s, i) => {
        const days = computed[i]!;
        const today = localDate(now, s.timeZone);
        const labelEnd = addDays(today, LABEL_DAYS - 1);
        const byDate = new Map(days.map((d) => [d.date, d]));
        const inLabel = days.filter((d) => d.date >= today && d.date <= labelEnd).flatMap((d) => d.slots);
        const windowSlots = windows.get(s.orgId)!.flatMap((date) => byDate.get(date)?.slots ?? []).filter((slot) => minutes(slot.time) >= low && minutes(slot.time) < high);
        const hoursToday = byDate.get(today)?.hours ?? null;
        const nowMinute = minuteOfDay(now, s.timeZone);
        return [
          s.orgId,
          {
            nextFreeSlot: inLabel[0]?.start ?? null,
            openToday: hoursToday,
            openNow: hoursToday !== null && nowMinute >= minutes(hoursToday.opens) && nowMinute < minutes(hoursToday.closes),
            window: { count: windowSlots.length, first: windowSlots[0]?.start ?? null },
          },
        ];
      }),
    );
  }

  /** Days for each schedule over its own span, with closed dates, jobs and days off loaded in one go. */
  private async compute(schedules: readonly BusinessSchedule[], span: (s: BusinessSchedule) => { from: string; days: number }, now: Date, hours = 1): Promise<AvailabilityDay[][]> {
    if (schedules.length === 0) return [];
    const spans = schedules.map(span);
    const from = spans.map((s) => s.from).sort()[0]!;
    const to = spans.map((s) => addDays(s.from, s.days - 1)).sort().at(-1)!;
    const ids = schedules.map((s) => s.orgId);
    // A day boundary in any Indonesian zone falls within a day either side of the UTC dates.
    // A long booking reaches into the next day too.
    const window = [new Date(`${addDays(from, -1)}T00:00:00Z`), new Date(`${addDays(to, 3)}T00:00:00Z`)] as const;
    const [closed, busy, off, held] = await Promise.all([
      this.sources.closedDates(ids, from, to),
      busyTimes(this.commitments, this.holds, ids, ...window),
      this.sources.daysOff(ids, from, to),
      this.holds.active(ids, ...window),
    ]);
    const closedBy = groupBy(closed, (c) => c.orgId);
    const busyBy = groupBy(busy, (b) => b.orgId);
    const offBy = groupBy(off, (o) => o.orgId);
    const heldBy = groupBy(held, (h) => h.orgId);
    return schedules.map((s, i) =>
      availableDays(
        {
          timeZone: s.timeZone,
          hours: s.hours,
          closedDates: new Map((closedBy.get(s.orgId) ?? []).map((c) => [c.date, c.reason])),
          jobTakers: s.jobTakers,
          busy: busyBy.get(s.orgId) ?? [],
          daysOff: offBy.get(s.orgId) ?? [],
          holds: heldBy.get(s.orgId) ?? [],
        },
        { ...spans[i]!, now, hours },
      ),
    );
  }
}
