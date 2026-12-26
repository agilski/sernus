import { aProfile, aQuoteService, BEKASI, JAKARTA, anArea } from '@/utils/test-catalog';
import { footerMode, longestWarranty, mainAction, reviewAge, scheduleRows, servedCityNames, weekStart } from '@/utils/profile-rules';

const going = { bookingId: '0190a000-0000-7000-8000-0000000000f1', type: 'standard' as const, serviceTitle: 'AC cleaning', status: 'booked' as const, scheduledAt: '2026-11-14T03:30:00.000Z', allDay: false };

describe('footerMode (C02 provider profile footer)', () => {
  it('books by default', () => {
    expect(footerMode(aProfile())).toBe('book');
  });

  it('an ongoing service wins over everything: View booking and Chat', () => {
    expect(footerMode(aProfile({ ongoing: going, servesAddress: false, acceptingBookings: false }))).toBe('ongoing');
  });

  it('paused bookings come before the address check', () => {
    expect(footerMode(aProfile({ acceptingBookings: false, servesAddress: false }))).toBe('paused');
  });

  it('an address outside its cities blocks booking; no address picked does not', () => {
    expect(footerMode(aProfile({ servesAddress: false }))).toBe('outOfArea');
    expect(footerMode(aProfile({ servesAddress: null }))).toBe('book');
  });
});

describe('mainAction', () => {
  it('Book now with a standard service, Request a quote when it only quotes', () => {
    expect(mainAction(aProfile())).toBe('book');
    expect(mainAction(aProfile({ services: [aQuoteService()] }))).toBe('quote');
  });
});

describe('servedCityNames', () => {
  it('names the cities it serves in the catalog order, skipping unknown ones', () => {
    const areas = [anArea(), anArea({ id: JAKARTA, slug: 'jakarta', name: { en: 'Jakarta' } })];
    expect(servedCityNames([JAKARTA, BEKASI, '0190a000-0000-7000-8000-0000000000e9'], areas, 'en')).toEqual(['Bekasi', 'Jakarta']);
  });
});

describe('longestWarranty (the "Up to 1 year" summary)', () => {
  const w = (value: number, unit: 'days' | 'months' | 'years') => ({ id: `0190a000-0000-7000-8000-00000000090${value}`, title: 't', covered: 'c', length: { value, unit }, services: [] });

  it('picks the longest across units', () => {
    expect(longestWarranty([w(90, 'days'), w(1, 'years'), w(6, 'months')])).toEqual({ value: 1, unit: 'years' });
    expect(longestWarranty([w(400, 'days'), w(1, 'years')])).toEqual({ value: 400, unit: 'days' });
  });

  it('none without warranties', () => {
    expect(longestWarranty([])).toBeNull();
  });
});

describe('weekStart and scheduleRows (Opening hours sheet)', () => {
  it('starts the week on Monday', () => {
    expect(weekStart('2026-11-20')).toBe('2026-11-16');
    expect(weekStart('2026-11-16')).toBe('2026-11-16');
    expect(weekStart('2026-11-22')).toBe('2026-11-16');
  });

  it('hours, a closed date with its reason, a day off, and today marked', () => {
    const day = (date: string, rest: object) => ({ date, hours: null, closed: false, closedReason: null, slots: [], ...rest });
    const rows = scheduleRows(
      [
        day('2026-11-19', { closed: true, closedReason: 'Public holiday' }),
        day('2026-11-20', { hours: { opens: '08:00', closes: '17:00' }, slots: [{ start: '2026-11-20T06:00:00.000Z', time: '13:00' }] }),
        day('2026-11-22', {}),
      ],
      '2026-11-20',
    );
    expect(rows).toEqual([
      { date: '2026-11-19', kind: 'closed', reason: 'Public holiday', today: false },
      { date: '2026-11-20', kind: 'open', opens: '08:00', closes: '17:00', today: true },
      { date: '2026-11-22', kind: 'dayOff', today: false },
    ]);
  });
});

describe('reviewAge ("2 weeks ago")', () => {
  const now = new Date('2026-11-20T03:00:00.000Z');
  const ago = (days: number) => new Date(now.getTime() - days * 86_400_000).toISOString();

  it('today, then days, weeks, months and years', () => {
    expect(reviewAge(ago(0.5), now)).toEqual({ unit: 'today', count: 0 });
    expect(reviewAge(ago(1), now)).toEqual({ unit: 'days', count: 1 });
    expect(reviewAge(ago(6), now)).toEqual({ unit: 'days', count: 6 });
    expect(reviewAge(ago(14), now)).toEqual({ unit: 'weeks', count: 2 });
    expect(reviewAge(ago(29), now)).toEqual({ unit: 'weeks', count: 4 });
    expect(reviewAge(ago(30), now)).toEqual({ unit: 'months', count: 1 });
    expect(reviewAge(ago(364), now)).toEqual({ unit: 'months', count: 12 });
    expect(reviewAge(ago(365), now)).toEqual({ unit: 'years', count: 1 });
  });
});
