import { dateOn, fullDate, stepTime } from './booking-dates';

describe('booking dates', () => {
  it('writes a calendar date as the booking frames do', () => {
    expect(fullDate('2026-11-14', 'en')).toBe('Sat, 14 Nov 2026');
  });

  it('finds the date an instant falls on, on the given clock', () => {
    expect(dateOn('2026-11-13T18:00:00.000Z', 'Asia/Jakarta')).toBe('2026-11-14');
    expect(dateOn('2026-11-13T18:00:00.000Z', 'UTC')).toBe('2026-11-13');
  });

  it('writes a timeline step as day, month and 24-hour time on the given clock', () => {
    expect(stepTime('2026-11-12T12:05:00.000Z', 'en', 'Asia/Jakarta')).toBe('12 Nov, 19:05');
    expect(stepTime('2026-11-12T17:30:00.000Z', 'en', 'Asia/Jayapura')).toBe('13 Nov, 02:30');
  });
});
