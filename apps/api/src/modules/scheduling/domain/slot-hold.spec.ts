import { describe, expect, it } from 'vitest';
import { checkSlot, type Schedule } from './availability.js';
import { canCover, strandedHolds } from './member-availability.js';
import { SlotHold, type Hold } from './slot-hold.js';

const TZ = 'Asia/Jakarta';
const ANA = 'member-ana';
const BUDI = 'member-budi';
/** Mon–Sat 08:00–17:00. */
const hours = [1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, opensMinute: 8 * 60, closesMinute: 17 * 60 }));
const schedule = (overrides: Partial<Schedule> = {}): Schedule => ({ timeZone: TZ, hours, closedDates: new Map(), jobTakers: [ANA], busy: [], daysOff: [], holds: [], ...overrides });
/** Sunday 2026-12-13 20:00 in Jakarta. */
const NOW = new Date('2026-12-13T13:00:00.000Z');
/** Monday 14 Dec at hh:mm in Jakarta. */
const mon = (hhmm: string) => new Date(`2026-12-14T${hhmm}:00+07:00`);
const span = (from: string, to: string) => ({ start: mon(from), end: mon(to) });
const hold = (id: string, from: string, to: string, allDay = false): Hold => ({ holdId: id, ...span(from, to), allDay });
const none = { busy: [], daysOff: [] };

describe('Unassigned holds take one person each (roadmap 5.4)', () => {
  it('with no holds, anyone free covers it', () => {
    expect(canCover([ANA], none, [], span('09:00', '10:00'), TZ)).toBe(true);
    expect(canCover([], none, [], span('09:00', '10:00'), TZ)).toBe(false);
  });

  it('one person, one hold at that time: taken; with a second person: free', () => {
    const holds = [hold('h1', '09:00', '10:00')];
    expect(canCover([ANA], none, holds, span('09:00', '10:00'), TZ)).toBe(false);
    expect(canCover([ANA, BUDI], none, holds, span('09:00', '10:00'), TZ)).toBe(true);
  });

  it('a hold needs its travel hour too; exactly an hour apart fits the same person', () => {
    const holds = [hold('h1', '09:00', '10:00')];
    expect(canCover([ANA], none, holds, span('10:00', '11:00'), TZ)).toBe(false);
    expect(canCover([ANA], none, holds, span('11:00', '12:00'), TZ)).toBe(true);
  });

  it('the whole span counts: a 3-hour booking clashes with a hold two hours later', () => {
    const holds = [hold('h1', '14:00', '15:00')];
    expect(canCover([ANA], none, holds, span('10:00', '13:00'), TZ)).toBe(true);
    expect(canCover([ANA], none, holds, span('10:00', '14:00'), TZ)).toBe(false);
  });

  it('an all-day hold takes someone’s whole day', () => {
    const holds = [hold('h1', '00:00', '23:59', true)];
    expect(canCover([ANA], none, holds, span('16:00', '17:00'), TZ)).toBe(false);
    expect(canCover([ANA, BUDI], none, holds, span('16:00', '17:00'), TZ)).toBe(true);
  });

  it('holds go to whoever is free for them: Ana’s job leaves the 09:00 hold to Budi, so Ana takes 13:00', () => {
    const busy = [{ jobId: 'j1', memberId: ANA, start: mon('09:00'), end: mon('10:00'), allDay: false }];
    const holds = [hold('h1', '09:00', '10:00')];
    expect(canCover([ANA, BUDI], { busy, daysOff: [] }, holds, span('13:00', '14:00'), TZ)).toBe(true);
    // Both busy at 09:00 between the job and the hold: nobody left for another 09:00.
    expect(canCover([ANA, BUDI], { busy, daysOff: [] }, holds, span('09:00', '10:00'), TZ)).toBe(false);
  });

  it('a hold nobody can take any more (overbooked already) doesn’t block other times', () => {
    const holds = [hold('h1', '09:00', '10:00'), hold('h2', '09:00', '10:00')];
    expect(canCover([ANA], none, holds, span('09:00', '10:00'), TZ)).toBe(false);
    expect(canCover([ANA], none, holds, span('13:00', '14:00'), TZ)).toBe(true);
  });
});

describe('Checking a slot at Submit (BK-21)', () => {
  it('an offered slot with someone free: ok', () => {
    expect(checkSlot(schedule(), span('09:00', '10:00'), false, NOW)).toBe('ok');
  });

  it('taken by a hold made meanwhile ("This time was just taken")', () => {
    expect(checkSlot(schedule({ holds: [hold('h1', '09:00', '10:00')] }), span('09:00', '10:00'), false, NOW)).toBe('taken');
  });

  it('not offered: off the hourly grid, before the lead time, past the horizon, closed or outside hours', () => {
    expect(checkSlot(schedule(), span('09:30', '10:30'), false, NOW)).toBe('not_offered');
    expect(checkSlot(schedule(), span('16:00', '17:00'), false, NOW)).toBe('ok');
    expect(checkSlot(schedule(), span('17:00', '18:00'), false, NOW)).toBe('not_offered');
    expect(checkSlot(schedule(), span('09:00', '10:00'), false, new Date('2026-12-14T00:30:00.000Z'))).toBe('not_offered');
    expect(checkSlot(schedule({ closedDates: new Map([['2026-12-14', null]]) }), span('09:00', '10:00'), false, NOW)).toBe('not_offered');
    const sunday = { start: new Date('2026-12-20T09:00:00+07:00'), end: new Date('2026-12-20T10:00:00+07:00') };
    expect(checkSlot(schedule(), sunday, false, NOW)).toBe('not_offered');
    const far = { start: new Date('2027-01-12T09:00:00+07:00'), end: new Date('2027-01-12T10:00:00+07:00') };
    expect(checkSlot(schedule(), far, false, NOW)).toBe('not_offered');
  });

  it('a long booking may run past closing (BK-15), but its whole span must be covered', () => {
    expect(checkSlot(schedule(), span('16:00', '19:00'), false, NOW)).toBe('ok');
    const busy = [{ jobId: 'j1', memberId: ANA, start: mon('19:30'), end: mon('20:30'), allDay: false }];
    expect(checkSlot(schedule({ busy }), span('16:00', '19:00'), false, NOW)).toBe('taken');
  });

  it('a full day: an open day after the lead time, with someone free all day', () => {
    const day = { start: new Date('2026-12-14T00:00:00+07:00'), end: new Date('2026-12-15T00:00:00+07:00') };
    expect(checkSlot(schedule(), day, true, NOW)).toBe('ok');
    expect(checkSlot(schedule({ holds: [hold('h1', '15:00', '16:00')] }), day, true, NOW)).toBe('taken');
    expect(checkSlot(schedule(), day, true, new Date('2026-12-14T00:30:00.000Z'))).toBe('not_offered');
    expect(checkSlot(schedule({ daysOff: [{ memberId: ANA, date: '2026-12-14' }] }), day, true, NOW)).toBe('taken');
  });
});

describe('A hold (SlotHeld, SlotReleased)', () => {
  const place = () => SlotHold.place({ id: 'hold-1', orgId: 'org-1', bookingId: 'b-1', ...span('09:00', '11:00'), allDay: false, now: NOW });

  it('placing raises SlotHeld with the booking and its time', () => {
    const h = place();
    expect(h.pullEvents()).toEqual([
      { type: 'SlotHeld', occurredAt: NOW, payload: { orgId: 'org-1', holdId: 'hold-1', bookingId: 'b-1', start: mon('09:00').toISOString(), end: mon('11:00').toISOString(), allDay: false } },
    ]);
  });

  it('releasing once raises SlotReleased with the reason; again changes nothing', () => {
    const h = place();
    h.pullEvents();
    const later = new Date(NOW.getTime() + 60_000);
    expect(h.release('declined', later)).toBe(true);
    expect(h.snapshot()).toMatchObject({ releasedAt: later, releaseReason: 'declined' });
    expect(h.pullEvents()).toEqual([{ type: 'SlotReleased', occurredAt: later, payload: { orgId: 'org-1', holdId: 'hold-1', bookingId: 'b-1', reason: 'declined' } }]);
    expect(h.release('cancelled', later)).toBe(false);
    expect(h.pullEvents()).toEqual([]);
  });
});

describe('Changes that would leave a held booking with nobody (decided 2026-12-13)', () => {
  const holds = [hold('h1', '09:00', '10:00'), hold('h2', '13:00', '14:00')];

  it('taking away the only person strands every hold; with a second person, nothing', () => {
    expect(strandedHolds({ members: [ANA], commitments: none }, { members: [], commitments: none }, holds, TZ).map((h) => h.holdId)).toEqual(['h1', 'h2']);
    expect(strandedHolds({ members: [ANA, BUDI], commitments: none }, { members: [BUDI], commitments: none }, holds, TZ)).toEqual([]);
  });

  it('a day off strands the holds on that day only', () => {
    const tuesday = [...holds, { holdId: 'h3', start: new Date('2026-12-15T09:00:00+07:00'), end: new Date('2026-12-15T10:00:00+07:00'), allDay: false }];
    const off = { busy: [], daysOff: [{ memberId: ANA, date: '2026-12-14' }] };
    expect(strandedHolds({ members: [ANA], commitments: none }, { members: [ANA], commitments: off }, tuesday, TZ).map((h) => h.holdId)).toEqual(['h1', 'h2']);
  });

  it('a hold that had nobody already isn’t blamed on the change', () => {
    const overbooked = [hold('h1', '09:00', '10:00'), hold('h2', '09:00', '10:00')];
    expect(strandedHolds({ members: [ANA, BUDI], commitments: none }, { members: [ANA], commitments: none }, overbooked, TZ).map((h) => h.holdId)).toEqual(['h2']);
    expect(strandedHolds({ members: [ANA], commitments: none }, { members: [ANA], commitments: none }, overbooked, TZ)).toEqual([]);
  });
});
