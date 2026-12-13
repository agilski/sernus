import { describe, expect, it } from 'vitest';
import { availableDays, type Schedule } from './availability.js';

const TZ = 'Asia/Jakarta';
const ANA = 'member-ana';
const BUDI = 'member-budi';
/** Mon–Sat 08:00–12:00 (short days keep the slot lists readable). */
const hours = [1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, opensMinute: 8 * 60, closesMinute: 12 * 60 }));
const schedule = (overrides: Partial<Schedule> = {}): Schedule => ({ timeZone: TZ, hours, closedDates: new Map(), jobTakers: [ANA], busy: [], daysOff: [], holds: [], ...overrides });
/** Sunday 2026-12-13 20:00 in Jakarta: Monday 14th is fully ahead. */
const SUNDAY_EVENING = new Date('2026-12-13T13:00:00.000Z');
const times = (days: ReturnType<typeof availableDays>) => days.map((d) => `${d.date} ${d.slots.map((s) => s.time).join(',')}`);
const at = (iso: string) => new Date(iso);

describe('Free slots (roadmap 5.1)', () => {
  it('hourly from opening while the hour fits before closing', () => {
    const [monday] = availableDays(schedule(), { from: '2026-12-14', days: 1, now: SUNDAY_EVENING });
    expect(monday).toEqual({
      date: '2026-12-14',
      hours: { opens: '08:00', closes: '12:00' },
      closed: false,
      closedReason: null,
      slots: [
        { start: '2026-12-14T01:00:00.000Z', time: '08:00' },
        { start: '2026-12-14T02:00:00.000Z', time: '09:00' },
        { start: '2026-12-14T03:00:00.000Z', time: '10:00' },
        { start: '2026-12-14T04:00:00.000Z', time: '11:00' },
      ],
    });
  });

  it('starts on the half hour for a business that opens at :30', () => {
    const halves = [{ weekday: 1, opensMinute: 8 * 60 + 30, closesMinute: 12 * 60 }];
    expect(times(availableDays(schedule({ hours: halves }), { from: '2026-12-14', days: 1, now: SUNDAY_EVENING }))).toEqual(['2026-12-14 08:30,09:30,10:30']);
  });

  it('no slots on a weekday without hours or on a closed date (shown as Closed, with its reason)', () => {
    const days = availableDays(schedule({ closedDates: new Map([['2026-12-15', 'Staff training']]) }), { from: '2026-12-13', days: 3, now: SUNDAY_EVENING });
    expect(days.map((d) => [d.date, d.hours, d.closed, d.closedReason, d.slots.length])).toEqual([
      ['2026-12-13', null, false, null, 0],
      ['2026-12-14', { opens: '08:00', closes: '12:00' }, false, null, 4],
      ['2026-12-15', null, true, 'Staff training', 0],
    ]);
  });

  it('only slots starting at least 2 hours from now', () => {
    // Monday 08:30 in Jakarta: 10:30 is the earliest start, so 11:00 is the first slot.
    const days = availableDays(schedule(), { from: '2026-12-14', days: 1, now: at('2026-12-14T01:30:00.000Z') });
    expect(times(days)).toEqual(['2026-12-14 11:00']);
    expect(times(availableDays(schedule(), { from: '2026-12-14', days: 1, now: at('2026-12-14T02:00:00.000Z') }))).toEqual(['2026-12-14 11:00']);
    expect(times(availableDays(schedule(), { from: '2026-12-14', days: 1, now: at('2026-12-14T02:01:00.000Z') }))).toEqual(['2026-12-14 ']);
  });

  it('nothing in the past or past the 30-day horizon', () => {
    const days = availableDays(schedule(), { from: '2026-12-12', days: 2, now: SUNDAY_EVENING });
    expect(days.map((d) => d.slots.length)).toEqual([0, 0]);
    // Sunday the 13th is day 1 of 30, so Monday 2027-01-11 is day 30 and Tuesday the 12th is past it.
    const edge = availableDays(schedule(), { from: '2027-01-11', days: 2, now: SUNDAY_EVENING });
    expect(edge.map((d) => [d.date, d.slots.length])).toEqual([
      ['2027-01-11', 4],
      ['2027-01-12', 0],
    ]);
  });

  it('a slot is free while one member who takes jobs is free (BK-11)', () => {
    // Ana's job 09:00–11:00 also takes the hour of travel either side (5.2), so 08:00 and 11:00 go too.
    const anaBusy = { jobId: 'j1', memberId: ANA, start: at('2026-12-14T02:00:00.000Z'), end: at('2026-12-14T04:00:00.000Z'), allDay: false };
    const busyAna = schedule({ busy: [anaBusy] });
    expect(times(availableDays(busyAna, { from: '2026-12-14', days: 1, now: SUNDAY_EVENING }))).toEqual(['2026-12-14 ']);
    const twoPeople = schedule({ jobTakers: [ANA, BUDI], busy: [anaBusy] });
    expect(times(availableDays(twoPeople, { from: '2026-12-14', days: 1, now: SUNDAY_EVENING }))).toEqual(['2026-12-14 08:00,09:00,10:00,11:00']);
  });

  it('keeps an hour of travel time around each job; exactly an hour is enough (5.2)', () => {
    // A job 07:00–08:00: 08:00 has no travel time, 09:00 has an hour.
    const busy = [{ jobId: 'j1', memberId: ANA, start: at('2026-12-14T00:00:00.000Z'), end: at('2026-12-14T01:00:00.000Z'), allDay: false }];
    expect(times(availableDays(schedule({ busy }), { from: '2026-12-14', days: 1, now: SUNDAY_EVENING }))).toEqual(['2026-12-14 09:00,10:00,11:00']);
  });

  it('travel time reaches across midnight (a business open from 00:00)', () => {
    const night = [{ weekday: 1, opensMinute: 0, closesMinute: 3 * 60 }];
    // A job Sunday 23:00–23:30 leaves no travel time for Monday 00:00; 01:00 is fine.
    const late = [{ jobId: 'j1', memberId: ANA, start: at('2026-12-13T16:00:00.000Z'), end: at('2026-12-13T16:30:00.000Z'), allDay: false }];
    const days = availableDays(schedule({ hours: night, busy: late }), { from: '2026-12-14', days: 1, now: at('2026-12-13T08:00:00.000Z') });
    expect(times(days)).toEqual(['2026-12-14 01:00,02:00']);
  });

  it('an all-day job takes the member’s whole day (5.2)', () => {
    const event = { jobId: 'event', memberId: ANA, start: at('2026-12-14T01:00:00.000Z'), end: at('2026-12-14T02:00:00.000Z'), allDay: true };
    const days = availableDays(schedule({ busy: [event] }), { from: '2026-12-14', days: 2, now: SUNDAY_EVENING });
    expect(times(days)).toEqual(['2026-12-14 ', '2026-12-15 08:00,09:00,10:00,11:00']);
  });

  it('nobody to take the job, or the whole team off that day: no slots', () => {
    expect(times(availableDays(schedule({ jobTakers: [] }), { from: '2026-12-14', days: 1, now: SUNDAY_EVENING }))).toEqual(['2026-12-14 ']);
    const off = schedule({ jobTakers: [ANA, BUDI], daysOff: [{ memberId: ANA, date: '2026-12-14' }, { memberId: BUDI, date: '2026-12-14' }] });
    expect(times(availableDays(off, { from: '2026-12-14', days: 2, now: SUNDAY_EVENING }))).toEqual(['2026-12-14 ', '2026-12-15 08:00,09:00,10:00,11:00']);
    const oneOff = schedule({ jobTakers: [ANA, BUDI], daysOff: [{ memberId: ANA, date: '2026-12-14' }] });
    expect(availableDays(oneOff, { from: '2026-12-14', days: 1, now: SUNDAY_EVENING })[0]?.slots).toHaveLength(4);
  });

  it('works on the provider’s clock in another zone (Makassar, UTC+8)', () => {
    const [monday] = availableDays(schedule({ timeZone: 'Asia/Makassar' }), { from: '2026-12-14', days: 1, now: SUNDAY_EVENING });
    expect(monday?.slots[0]).toEqual({ start: '2026-12-14T00:00:00.000Z', time: '08:00' });
  });

  it('a held booking takes one person: with only Ana, its hour and the travel hour either side go (5.4)', () => {
    const held = { holdId: 'h1', start: at('2026-12-14T03:00:00.000Z'), end: at('2026-12-14T04:00:00.000Z'), allDay: false };
    expect(times(availableDays(schedule({ holds: [held] }), { from: '2026-12-14', days: 1, now: SUNDAY_EVENING }))).toEqual(['2026-12-14 08:00']);
    expect(times(availableDays(schedule({ holds: [held], jobTakers: [ANA, BUDI] }), { from: '2026-12-14', days: 1, now: SUNDAY_EVENING }))).toEqual(['2026-12-14 08:00,09:00,10:00,11:00']);
  });

  it('for a longer booking, only starts whose whole span someone can cover (5.4)', () => {
    const busy = [{ jobId: 'j1', memberId: ANA, start: at('2026-12-14T05:00:00.000Z'), end: at('2026-12-14T06:00:00.000Z'), allDay: false }];
    // Ana's job at 12:00–13:00: a 2-hour booking fits at 08:00 or 09:00 (ending by 11:00 leaves the travel hour).
    expect(times(availableDays(schedule({ busy }), { from: '2026-12-14', days: 1, now: SUNDAY_EVENING, hours: 2 }))).toEqual(['2026-12-14 08:00,09:00']);
    expect(times(availableDays(schedule({ busy }), { from: '2026-12-14', days: 1, now: SUNDAY_EVENING }))).toEqual(['2026-12-14 08:00,09:00,10:00']);
  });
});

