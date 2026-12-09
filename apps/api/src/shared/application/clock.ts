/** "Now" for use cases, so time rules are testable. Bound to the system clock in PlatformClockModule. */
export interface Clock {
  now(): Date;
}

export const CLOCK = Symbol('Clock');

export const systemClock: Clock = { now: () => new Date() };
