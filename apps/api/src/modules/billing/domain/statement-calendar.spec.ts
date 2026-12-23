import { describe, expect, it } from 'vitest';
import { monthRange, previousMonth, statementDueOn, statementMonthOf, statementOverdueAt, statementPauseAt, statementReference, statementReminderTimes } from './statement-calendar.js';

const wib = (s: string) => new Date(`${s}+07:00`);

describe('the statement calendar (WIB, 13.2)', () => {
  it('a month is the WIB calendar month: 31 Jan 23:30 WIB is January, 1 Feb 00:30 WIB is February', () => {
    expect(statementMonthOf(wib('2027-01-31T23:30:00'))).toBe('2027-01');
    expect(statementMonthOf(wib('2027-02-01T00:30:00'))).toBe('2027-02');
    expect(previousMonth('2027-01')).toBe('2026-12');
    expect(previousMonth('2027-03')).toBe('2027-02');
  });

  it('a month runs from 00:00 WIB on the 1st to 00:00 WIB on the next 1st', () => {
    expect(monthRange('2026-12')).toEqual({ from: wib('2026-12-01T00:00:00'), to: wib('2027-01-01T00:00:00') });
  });

  it('due on the 15th of the next month; overdue from the 16th; bookings pause from the 22nd', () => {
    expect(statementDueOn('2027-01')).toBe('2027-02-15');
    expect(statementDueOn('2026-12')).toBe('2027-01-15');
    expect(statementOverdueAt('2027-01')).toEqual(wib('2027-02-16T00:00:00'));
    expect(statementPauseAt('2027-01')).toEqual(wib('2027-02-22T00:00:00'));
  });

  it('reminders at 09:00 WIB on the 12th and the 15th of the next month', () => {
    expect(statementReminderTimes('2027-01')).toEqual([wib('2027-02-12T09:00:00'), wib('2027-02-15T09:00:00')]);
  });

  it('references are ADM-YYMM-NNNN for the month the fees are for', () => {
    expect(statementReference('2027-01', 12)).toBe('ADM-2701-0012');
    expect(statementReference('2027-01', 10_000)).toBe('ADM-2701-10000');
    expect(() => statementReference('2027-01', 0)).toThrow(RangeError);
  });
});
