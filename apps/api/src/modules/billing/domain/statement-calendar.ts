import { STATEMENT_DUE_DAY, STATEMENT_PAUSE_DAYS, STATEMENT_REMINDER_DAYS } from '@sernus/contracts';
import { addDays, localDate, utcAt } from '../../../shared/domain/zoned-time.js';

/**
 * Admin fee statements follow Sernus's home calendar (WIB) for every business (decided 2026-12-23):
 * the month a fee falls in, the 1st it is issued, the 15th it is due and the days after.
 */
export const STATEMENT_TIME_ZONE = 'Asia/Jakarta';
const REMINDER_MINUTE = 9 * 60;
const MAX_NUMBER = 99_999;

const pad = (n: number) => String(n).padStart(2, '0');

/** `YYYY-MM` of `at` on the WIB calendar. */
export const statementMonthOf = (at: Date): string => localDate(at, STATEMENT_TIME_ZONE).slice(0, 7);

const shift = (month: string, by: number): string => {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const index = y * 12 + (m - 1) + by;
  return `${Math.floor(index / 12)}-${pad((index % 12) + 1)}`;
};

export const previousMonth = (month: string): string => shift(month, -1);
export const nextMonth = (month: string): string => shift(month, 1);

/** From 00:00 WIB on the 1st up to (not including) 00:00 WIB on the next month's 1st. */
export const monthRange = (month: string): { from: Date; to: Date } => ({
  from: utcAt(`${month}-01`, 0, STATEMENT_TIME_ZONE),
  to: utcAt(`${nextMonth(month)}-01`, 0, STATEMENT_TIME_ZONE),
});

/** The 15th of the following month (due by the end of that day). */
export const statementDueOn = (month: string): string => `${nextMonth(month)}-${pad(STATEMENT_DUE_DAY)}`;

/** The day after the due date begins: unpaid statements are overdue (warning banner). */
export const statementOverdueAt = (month: string): Date => utcAt(addDays(statementDueOn(month), 1), 0, STATEMENT_TIME_ZONE);

/** 7 days after the due date: an unpaid statement pauses the business's bookings. */
export const statementPauseAt = (month: string): Date => utcAt(addDays(statementDueOn(month), STATEMENT_PAUSE_DAYS), 0, STATEMENT_TIME_ZONE);

/** 09:00 WIB on the 12th and the 15th of the following month. */
export const statementReminderTimes = (month: string): Date[] =>
  STATEMENT_REMINDER_DAYS.map((day) => utcAt(`${nextMonth(month)}-${pad(day)}`, REMINDER_MINUTE, STATEMENT_TIME_ZONE));

/** `ADM-YYMM-NNNN`: the month the fees are for, then its number in that month (from 1, at least 4 digits). */
export const statementReference = (month: string, n: number): string => {
  if (!Number.isInteger(n) || n < 1 || n > MAX_NUMBER) throw new RangeError(`A statement number is 1–${MAX_NUMBER}`);
  return `ADM-${month.slice(2, 4)}${month.slice(5, 7)}-${String(n).padStart(4, '0')}`;
};
