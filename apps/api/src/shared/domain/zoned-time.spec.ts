import { addDays, localDate, minuteOfDay, utcAt, weekdayOf } from './zoned-time.js';

describe('Wall-clock time in a time zone (Indonesia spans three)', () => {
  // 2026-12-11 17:30 UTC is 00:30 on the 12th in Jakarta (UTC+7), 01:30 in Makassar, 02:30 in Jayapura.
  const at = new Date('2026-12-11T17:30:00.000Z');

  it('gives the local date and the minute of the day', () => {
    expect([localDate(at, 'Asia/Jakarta'), minuteOfDay(at, 'Asia/Jakarta')]).toEqual(['2026-12-12', 30]);
    expect([localDate(at, 'Asia/Makassar'), minuteOfDay(at, 'Asia/Makassar')]).toEqual(['2026-12-12', 90]);
    expect([localDate(at, 'Asia/Jayapura'), minuteOfDay(at, 'Asia/Jayapura')]).toEqual(['2026-12-12', 150]);
    expect(localDate(at, 'UTC')).toBe('2026-12-11');
  });

  it('turns a local date and time into UTC', () => {
    expect(utcAt('2026-12-14', 8 * 60, 'Asia/Jakarta').toISOString()).toBe('2026-12-14T01:00:00.000Z');
    expect(utcAt('2026-12-14', 8 * 60 + 30, 'Asia/Makassar').toISOString()).toBe('2026-12-14T00:30:00.000Z');
    expect(utcAt('2026-12-14', 3 * 60, 'Asia/Jayapura').toISOString()).toBe('2026-12-13T18:00:00.000Z');
  });

  it('handles a zone with daylight saving on its change day', () => {
    // Berlin moves to UTC+2 at 02:00 on 2027-03-28; 10:00 that day is 08:00 UTC.
    expect(utcAt('2027-03-28', 10 * 60, 'Europe/Berlin').toISOString()).toBe('2027-03-28T08:00:00.000Z');
    expect(utcAt('2027-03-27', 10 * 60, 'Europe/Berlin').toISOString()).toBe('2027-03-27T09:00:00.000Z');
  });

  it('names the ISO weekday and moves by calendar days', () => {
    expect(weekdayOf('2026-12-14')).toBe(1);
    expect(weekdayOf('2026-12-13')).toBe(7);
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
  });
});
