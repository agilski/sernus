import { cardLabel } from './availability-label';

// Friday 21 Nov 2026, 09:00 in Jakarta (UTC+7).
const now = new Date('2026-11-21T02:00:00.000Z');
const card = { serviceTypes: ['standard' as const], timeZone: 'Asia/Jakarta', nextFreeSlot: null as string | null, freeInWindow: null as { count: number; first: string | null } | null };
const wib = (date: string, time: string) => new Date(`${date}T${time}:00+07:00`).toISOString();

describe('card availability label', () => {
  it('shows Quote only for providers with no Book now service', () => {
    expect(cardLabel({ ...card, serviceTypes: ['quote'] }, false, now)).toEqual({ kind: 'quoteOnly', tone: 'quote' });
  });

  it('with no date picked: today, tomorrow, the next free day, or full this week', () => {
    expect(cardLabel({ ...card, nextFreeSlot: wib('2026-11-21', '13:00') }, false, now)).toEqual({ kind: 'today', tone: 'open' });
    expect(cardLabel({ ...card, nextFreeSlot: wib('2026-11-22', '08:00') }, false, now)).toEqual({ kind: 'tomorrow', tone: 'open' });
    expect(cardLabel({ ...card, nextFreeSlot: wib('2026-11-24', '08:00') }, false, now)).toEqual({ kind: 'next', tone: 'soon', date: '2026-11-24' });
    expect(cardLabel(card, false, now)).toEqual({ kind: 'full', tone: 'closed' });
  });

  it("counts days on the provider's own clock", () => {
    // 23:30 on Friday in Jakarta is already Saturday in Jayapura (UTC+9).
    const late = new Date(`2026-11-21T16:30:00.000Z`);
    const slot = new Date('2026-11-22T01:00:00.000Z').toISOString();
    expect(cardLabel({ ...card, nextFreeSlot: slot }, false, late).kind).toBe('tomorrow');
    expect(cardLabel({ ...card, timeZone: 'Asia/Jayapura', nextFreeSlot: slot }, false, late).kind).toBe('today');
  });

  it('with a date picked: 1 slot left, 2 or 3 slots, else the first free time (owner decided 2026-12-26)', () => {
    const first = wib('2026-11-21', '10:30');
    expect(cardLabel({ ...card, freeInWindow: { count: 1, first } }, true, now)).toEqual({ kind: 'lastSlot', tone: 'soon' });
    expect(cardLabel({ ...card, freeInWindow: { count: 2, first } }, true, now)).toEqual({ kind: 'slots', tone: 'open', count: 2 });
    expect(cardLabel({ ...card, freeInWindow: { count: 3, first } }, true, now)).toEqual({ kind: 'slots', tone: 'open', count: 3 });
    expect(cardLabel({ ...card, freeInWindow: { count: 4, first } }, true, now)).toEqual({ kind: 'from', tone: 'open', time: first });
    expect(cardLabel({ ...card, freeInWindow: { count: 0, first: null } }, true, now)).toEqual({ kind: 'noSlots', tone: 'closed' });
  });
});
