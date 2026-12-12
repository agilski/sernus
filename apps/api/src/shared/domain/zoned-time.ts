/**
 * Wall-clock dates and times in an IANA time zone, with `Intl` only. Times are stored in UTC and
 * a business's hours are in its own zone (Indonesia spans WIB, WITA and WIT).
 */

/** One formatter per zone: building one is far slower than using it (search ranks many providers). */
const formats = new Map<string, Intl.DateTimeFormat>();
const formatFor = (timeZone: string) => {
  let format = formats.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
    formats.set(timeZone, format);
  }
  return format;
};

const parts = (at: Date, timeZone: string) => {
  const out: Record<string, number> = {};
  const format = formatFor(timeZone);
  for (const p of format.formatToParts(at)) if (p.type !== 'literal') out[p.type] = Number(p.value);
  return out as { year: number; month: number; day: number; hour: number; minute: number; second: number };
};

const pad = (n: number) => String(n).padStart(2, '0');

/** `YYYY-MM-DD` of `at` in the time zone. */
export const localDate = (at: Date, timeZone: string): string => {
  const p = parts(at, timeZone);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
};

/** Minutes since local midnight of `at` in the time zone. */
export const minuteOfDay = (at: Date, timeZone: string): number => {
  const p = parts(at, timeZone);
  return p.hour * 60 + p.minute;
};

/** How far the zone is ahead of UTC at `at`, in milliseconds. */
const offsetAt = (at: Date, timeZone: string): number => {
  const p = parts(at, timeZone);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(at.getTime() / 1000) * 1000;
};

/**
 * Instants already worked out, by zone, date and minute: search asks the same few hundred for
 * every provider in a zone. Pure, so safe to keep; cleared when it grows past a bound.
 */
const instants = new Map<string, number>();
const MAX_INSTANTS = 50_000;

/** The UTC instant of a local date and minute of the day in the time zone. */
export const utcAt = (date: string, minute: number, timeZone: string): Date => {
  const key = `${timeZone}|${date}|${minute}`;
  const known = instants.get(key);
  if (known !== undefined) return new Date(known);
  if (instants.size >= MAX_INSTANTS) instants.clear();
  const utc = computeUtcAt(date, minute, timeZone);
  instants.set(key, utc.getTime());
  return utc;
};

const computeUtcAt = (date: string, minute: number, timeZone: string): Date => {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const wall = Date.UTC(y, m - 1, d, 0, minute);
  // Guess with the offset at the wall time, then correct once (enough for any daylight-saving change).
  let utc = wall - offsetAt(new Date(wall), timeZone);
  utc = wall - offsetAt(new Date(utc), timeZone);
  return new Date(utc);
};

/** ISO weekday of a calendar date: 1 = Monday … 7 = Sunday. */
export const weekdayOf = (date: string): number => {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  return day === 0 ? 7 : day;
};

/** The calendar date `days` after `date`. */
export const addDays = (date: string, days: number): string => {
  const at = new Date(`${date}T00:00:00Z`);
  at.setUTCDate(at.getUTCDate() + days);
  return at.toISOString().slice(0, 10);
};
