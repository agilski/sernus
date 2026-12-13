import { localDate } from '../../../shared/domain/zoned-time.js';

/** Reference months follow Sernus's home calendar (WIB), whatever the provider's time zone. */
const REFERENCE_TIME_ZONE = 'Asia/Jakarta';
/** Past 9999 bookings in a month the number simply grows to 5 digits. */
const MAX_NUMBER = 99_999;

/** `YYMM` of the month a booking is made in: each month's counter starts again at 1. */
export const referenceMonth = (at: Date): string => {
  const [year, month] = localDate(at, REFERENCE_TIME_ZONE).split('-');
  return `${year!.slice(2)}${month}`;
};

/** `SRN-YYMM-NNNN`: the month, then the booking's number in that month (from 1, at least 4 digits). */
export const bookingReference = (month: string, n: number): string => {
  if (!/^\d{4}$/.test(month)) throw new RangeError('A reference month is YYMM');
  if (!Number.isInteger(n) || n < 1 || n > MAX_NUMBER) throw new RangeError(`A booking reference number is 1–${MAX_NUMBER}`);
  return `SRN-${month}-${String(n).padStart(4, '0')}`;
};
