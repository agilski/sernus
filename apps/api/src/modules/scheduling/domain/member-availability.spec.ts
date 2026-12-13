import { describe, expect, it } from 'vitest';
import type { BusyTime } from './availability.js';
import { conflictsOf, otherJobsOnDays, type Commitments } from './member-availability.js';

const TZ = 'Asia/Jakarta';
const ANA = 'member-ana';
const BUDI = 'member-budi';
/** A local Jakarta time on 2026-12-14 (or another date) as an instant. */
const wib = (time: string, date = '2026-12-14') => new Date(`${date}T${time}:00+07:00`);
const job = (id: string, start: string, end: string, memberId = ANA, allDay = false): BusyTime => ({ jobId: id, memberId, start: wib(start), end: wib(end), allDay });
const commitments = (busy: BusyTime[] = [], daysOff: Commitments['daysOff'] = []): Commitments => ({ busy, daysOff });
const slot = (start: string, end: string, extra: { jobId?: string; allDay?: boolean } = {}) => ({ start: wib(start), end: wib(end), ...extra });

describe('Can a member take this time? (roadmap 5.2, product.md → Scheduling rules)', () => {
  it('free with no jobs and no day off', () => {
    expect(conflictsOf(ANA, slot('10:00', '11:00'), commitments(), TZ)).toEqual([]);
  });

  it('overlapping hours: one person can’t have two jobs in the same hour', () => {
    const c = commitments([job('j1', '10:00', '12:00')]);
    expect(conflictsOf(ANA, slot('11:00', '12:00'), c, TZ)).toEqual(['overlap']);
    expect(conflictsOf(ANA, slot('09:30', '10:30'), c, TZ)).toEqual(['overlap']);
    expect(conflictsOf(BUDI, slot('11:00', '12:00'), c, TZ)).toEqual([]);
  });

  it('less than 1 hour of travel time before or after another job', () => {
    const c = commitments([job('j1', '10:00', '11:00')]);
    expect(conflictsOf(ANA, slot('11:00', '12:00'), c, TZ)).toEqual(['travel_gap']);
    expect(conflictsOf(ANA, slot('11:30', '12:30'), c, TZ)).toEqual(['travel_gap']);
    expect(conflictsOf(ANA, slot('09:00', '10:00'), c, TZ)).toEqual(['travel_gap']);
    // Exactly an hour between jobs is enough.
    expect(conflictsOf(ANA, slot('12:00', '13:00'), c, TZ)).toEqual([]);
    expect(conflictsOf(ANA, slot('08:00', '09:00'), c, TZ)).toEqual([]);
  });

  it('an all-day job blocks the whole day, whatever hours it is stored with', () => {
    const c = commitments([job('event', '08:00', '17:00', ANA, true)]);
    expect(conflictsOf(ANA, slot('19:00', '20:00'), c, TZ)).toEqual(['all_day_job']);
    expect(conflictsOf(ANA, slot('10:00', '11:00'), c, TZ)).toEqual(['all_day_job']);
    expect(conflictsOf(ANA, { start: wib('10:00', '2026-12-15'), end: wib('11:00', '2026-12-15') }, c, TZ)).toEqual([]);
  });

  it('a new all-day job needs the whole day free', () => {
    const c = commitments([job('j1', '19:00', '20:00')]);
    expect(conflictsOf(ANA, slot('08:00', '17:00', { allDay: true }), c, TZ)).toEqual(['overlap']);
    expect(conflictsOf(BUDI, slot('08:00', '17:00', { allDay: true }), c, TZ)).toEqual([]);
  });

  it('on leave: a whole day off on any day the job covers', () => {
    const c = commitments([], [{ memberId: ANA, date: '2026-12-15' }]);
    expect(conflictsOf(ANA, slot('10:00', '11:00'), c, TZ)).toEqual([]);
    const twoDays = { start: wib('08:00'), end: wib('17:00', '2026-12-15') };
    expect(conflictsOf(ANA, twoDays, c, TZ)).toEqual(['on_leave']);
  });

  it('every reason, most important first; the job being reassigned doesn’t clash with itself', () => {
    const c = commitments([job('j1', '10:00', '11:00'), job('j2', '12:00', '13:00'), job('event', '08:00', '09:00', ANA, true)], [{ memberId: ANA, date: '2026-12-14' }]);
    expect(conflictsOf(ANA, slot('10:30', '11:30'), c, TZ)).toEqual(['on_leave', 'all_day_job', 'overlap', 'travel_gap']);
    const reassign = commitments([job('j1', '10:00', '11:00')]);
    expect(conflictsOf(ANA, slot('10:00', '11:00', { jobId: 'j1' }), reassign, TZ)).toEqual([]);
  });

  it('the busy warning counts other jobs on the job’s days', () => {
    const c = commitments([job('j1', '08:00', '09:00'), job('j2', '15:00', '16:00'), job('j3', '10:00', '11:00', BUDI), { ...job('j4', '08:00', '09:00'), start: wib('08:00', '2026-12-15'), end: wib('09:00', '2026-12-15') }]);
    expect(otherJobsOnDays(ANA, slot('12:00', '13:00'), c, TZ)).toBe(2);
    expect(otherJobsOnDays(ANA, slot('12:00', '13:00', { jobId: 'j2' }), c, TZ)).toBe(1);
    expect(otherJobsOnDays(BUDI, slot('12:00', '13:00'), c, TZ)).toBe(1);
  });
});
