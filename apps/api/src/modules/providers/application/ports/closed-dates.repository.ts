import type { ClosedDate } from '@sernus/contracts';

/** Business-wide closed dates (`YYYY-MM-DD` in the provider's time zone). */
export interface ClosedDatesRepository {
  /** From `from` on, in date order. */
  list(orgId: string, from: string): Promise<ClosedDate[]>;
  /** Adds the date, or changes its reason if it is there already. */
  put(orgId: string, closed: ClosedDate): Promise<void>;
  remove(orgId: string, date: string): Promise<void>;
}

export const CLOSED_DATES_REPOSITORY = Symbol('ClosedDatesRepository');
