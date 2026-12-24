import { describe, expect, it } from 'vitest';
import { formatDate, formatDateTime, formatMonth, formatTime, formatTimeRange, intlLocale } from './format.js';

// Booking times are instants (UTC); they show on a named clock, usually the business's.
const JAKARTA = 'Asia/Jakarta'; // UTC+7
const JAYAPURA = 'Asia/Jayapura'; // UTC+9

describe('intlLocale', () => {
  it('writes English days first, as Figma and the API do ("Mon 23 Nov")', () => {
    expect(intlLocale('en')).toBe('en-GB');
  });
});

describe('formatDate', () => {
  it('writes a calendar date (YYYY-MM-DD) as "Mon 23 Nov", whatever the device clock', () => {
    expect(formatDate('2026-11-23', 'en')).toBe('Mon 23 Nov');
    expect(formatDate('2027-01-01', 'en')).toBe('Fri 1 Jan');
  });

  it('writes the same date on a device west of UTC', () => {
    const tz = process.env.TZ;
    process.env.TZ = 'America/Los_Angeles';
    try {
      expect(formatDate('2026-11-23', 'en')).toBe('Mon 23 Nov');
      expect(formatMonth('2026-12', 'en')).toBe('December 2026');
    } finally {
      process.env.TZ = tz;
    }
  });

  it('refuses something that isn’t a calendar date', () => {
    expect(() => formatDate('23/11/2026', 'en')).toThrow(RangeError);
    expect(() => formatDate('2026-02-30', 'en')).toThrow(RangeError);
  });
});

describe('formatMonth', () => {
  it('writes a month (YYYY-MM) as "December 2026"', () => {
    expect(formatMonth('2026-12', 'en')).toBe('December 2026');
    expect(() => formatMonth('2026-13', 'en')).toThrow(RangeError);
  });
});

describe('formatTime and formatDateTime', () => {
  it('write an instant on the given clock, 24-hour', () => {
    expect(formatTime('2026-11-23T03:30:00.000Z', 'en', JAKARTA)).toBe('10:30');
    expect(formatTime('2026-11-23T03:30:00.000Z', 'en', JAYAPURA)).toBe('12:30');
    expect(formatTime('2026-11-23T10:05:00.000Z', 'en', JAKARTA)).toBe('17:05');
    expect(formatDateTime('2026-11-23T03:30:00.000Z', 'en', JAKARTA)).toBe('Mon 23 Nov, 10:30');
  });

  it('move to the next day when the clock has passed midnight', () => {
    expect(formatDateTime('2026-11-23T16:30:00.000Z', 'en', JAKARTA)).toBe('Mon 23 Nov, 23:30');
    expect(formatDateTime('2026-11-23T16:30:00.000Z', 'en', JAYAPURA)).toBe('Tue 24 Nov, 01:30');
    expect(formatTime('2026-11-23T17:00:00.000Z', 'en', JAKARTA)).toBe('00:00');
  });

  it('refuse something that isn’t an instant', () => {
    expect(() => formatTime('10:30', 'en', JAKARTA)).toThrow(RangeError);
    expect(() => formatTime('2026-11-23', 'en', JAKARTA)).toThrow(RangeError);
  });
});

describe('formatTimeRange', () => {
  it('writes a visit as "10:30 - 12:30" on the given clock', () => {
    expect(formatTimeRange('2026-11-23T03:30:00.000Z', '2026-11-23T05:30:00.000Z', 'en', JAKARTA)).toBe('10:30 - 12:30');
  });
});
