/** Display rules for C01 Home. */

export type Greeting = 'morning' | 'afternoon' | 'evening';

/** Good morning before 12:00, Good afternoon until 18:00, Good evening after (owner decided 2026-12-26). */
export const greetingOf = (hour: number): Greeting => (hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening');

/** The hour (0–23) at `at` on the given clock. */
export const localHour = (at: Date, timeZone: string): number =>
  Number(new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', hourCycle: 'h23' }).format(at)) % 24;

/** The calendar day (YYYY-MM-DD) of a UTC time on the given clock. */
export const localDay = (iso: string, timeZone: string): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));

/** The first word of a name, for the greeting. */
export const firstName = (name: string): string => name.trim().split(/\s+/)[0] ?? '';
