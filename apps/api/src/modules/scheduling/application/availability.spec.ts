import { describe, expect, it } from 'vitest';
import { FakeClock } from '../../../../test/fakes/identity.fakes.js';
import { InMemoryScheduleSource, NoCommitments } from '../../../../test/fakes/scheduling.fakes.js';
import { AvailabilityService } from './availability.service.js';
import { ScheduleSources } from './ports/schedule-source.js';

const ORG = 'org-a';
const OTHER = 'org-b';
/** Thursday 2026-12-17 09:00 in Jakarta. */
const THURSDAY_9AM = new Date('2026-12-17T02:00:00.000Z');
const weekdays = [1, 2, 3, 4, 5].map((weekday) => ({ weekday, opensMinute: 8 * 60, closesMinute: 17 * 60 }));
const everyDay = [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ weekday, opensMinute: 8 * 60, closesMinute: 17 * 60 }));

const setup = () => {
  const source = new InMemoryScheduleSource();
  source.businesses.set(ORG, { orgId: ORG, timeZone: 'Asia/Jakarta', hours: weekdays, jobTakers: ['ana'] });
  source.businesses.set(OTHER, { orgId: OTHER, timeZone: 'Asia/Jakarta', hours: everyDay, jobTakers: ['budi'] });
  const sources = new ScheduleSources();
  sources.use(source);
  const clock = new FakeClock(THURSDAY_9AM);
  return { source, clock, service: new AvailabilityService(sources, new NoCommitments(), clock) };
};

describe('Availability for the booking form', () => {
  it('days from today by default, in the business’s zone', async () => {
    const { service } = setup();
    const result = await service.daysFor(ORG, { days: 2 });
    expect(result?.timeZone).toBe('Asia/Jakarta');
    expect(result?.days.map((d) => [d.date, d.slots[0]?.time, d.slots.length])).toEqual([
      ['2026-12-17', '11:00', 6],
      ['2026-12-18', '08:00', 9],
    ]);
  });

  it('shows closed dates with their reason', async () => {
    const { service, source } = setup();
    source.closed.push({ orgId: ORG, date: '2026-12-18', reason: 'Year-end stocktake' });
    const result = await service.daysFor(ORG, { from: '2026-12-18', days: 1 });
    expect(result?.days[0]).toMatchObject({ closed: true, closedReason: 'Year-end stocktake', slots: [] });
  });

  it('is null for a business it doesn’t know', async () => {
    expect(await setup().service.daysFor('nobody', { days: 1 })).toBeNull();
  });
});

describe('Availability on cards and the profile', () => {
  it('the next free slot within 7 days, today’s hours and whether it is open now', async () => {
    const { service } = setup();
    const summaries = await service.summaries([ORG, OTHER], {});
    expect(summaries.get(ORG)).toEqual({
      nextFreeSlot: '2026-12-17T04:00:00.000Z',
      openToday: { opens: '08:00', closes: '17:00' },
      openNow: true,
      window: { count: 42, first: '2026-12-17T04:00:00.000Z' },
    });
  });

  it('Full this week: no free slot in the next 7 days', async () => {
    const { service, source } = setup();
    source.businesses.set(ORG, { ...source.businesses.get(ORG)!, jobTakers: [] });
    expect((await service.summaries([ORG], {})).get(ORG)).toMatchObject({ nextFreeSlot: null, window: { count: 0, first: null } });
  });

  it('closed now outside hours and on a closed date', async () => {
    const { service, source, clock } = setup();
    clock.set(new Date('2026-12-17T11:00:00.000Z')); // 18:00 in Jakarta
    expect((await service.summaries([ORG], {})).get(ORG)?.openNow).toBe(false);
    clock.set(THURSDAY_9AM);
    source.closed.push({ orgId: ORG, date: '2026-12-17', reason: null });
    expect((await service.summaries([ORG], {})).get(ORG)).toMatchObject({ openNow: false, openToday: null });
  });

  it('When: today, tomorrow, this weekend or a date; Time of day narrows the slots', async () => {
    const { service } = setup();
    const window = async (when: Parameters<AvailabilityService['summaries']>[1]) => {
      const s = await service.summaries([ORG, OTHER], when);
      return [s.get(ORG)?.window, s.get(OTHER)?.window];
    };
    expect(await window({ when: { kind: 'tomorrow' } })).toEqual([
      { count: 9, first: '2026-12-18T01:00:00.000Z' },
      { count: 9, first: '2026-12-18T01:00:00.000Z' },
    ]);
    // Saturday and Sunday: ORG is closed at weekends.
    expect(await window({ when: { kind: 'weekend' } })).toEqual([
      { count: 0, first: null },
      { count: 18, first: '2026-12-19T01:00:00.000Z' },
    ]);
    expect(await window({ when: { kind: 'date', date: '2026-12-21' }, timeOfDay: 'afternoon' })).toEqual([
      { count: 5, first: '2026-12-21T05:00:00.000Z' },
      { count: 5, first: '2026-12-21T05:00:00.000Z' },
    ]);
    expect((await window({ when: { kind: 'today' }, timeOfDay: 'evening' }))[0]).toEqual({ count: 0, first: null });
  });

  it('This weekend on a Sunday is just that Sunday', async () => {
    const { service, clock } = setup();
    clock.set(new Date('2026-12-20T00:00:00.000Z')); // Sunday 07:00 in Jakarta
    expect((await service.summaries([OTHER], { when: { kind: 'weekend' } })).get(OTHER)?.window).toEqual({ count: 8, first: '2026-12-20T02:00:00.000Z' });
  });

  it('a date outside today … today + 29 has no slots and loads nothing past the horizon', async () => {
    const { service, source } = setup();
    const asked: string[][] = [];
    const closedDates = source.closedDates.bind(source);
    source.closedDates = async (ids, from, to) => {
      asked.push([from, to]);
      return closedDates(ids, from, to);
    };
    for (const date of ['9999-12-31', '2026-12-16', '2027-01-16', '0001-01-01']) {
      expect((await service.summaries([OTHER], { when: { kind: 'date', date } })).get(OTHER)?.window).toEqual({ count: 0, first: null });
    }
    expect(asked.every(([from, to]) => from! >= '2026-12-17' && to! <= '2027-01-15')).toBe(true);
    expect((await service.summaries([OTHER], { when: { kind: 'date', date: '2027-01-15' } })).get(OTHER)?.window.count).toBe(9);
  });
});
