import type { DayOffStatus } from '@sernus/contracts';
import type { DayOffRequest } from '../../domain/day-off-request.js';

export interface DayOffRepository {
  /**
   * Saves a new request with its dates, activity lines and events. 'date_taken' (saving nothing)
   * when the member already holds one of the dates in another pending or approved request.
   */
  create(request: DayOffRequest): Promise<'saved' | 'date_taken'>;
  /**
   * Saves a decision or cancellation with its activity lines and events, only if nobody saved
   * the request since it was loaded (its `version`), bumping the version. False otherwise.
   */
  save(request: DayOffRequest): Promise<boolean>;
  /** A request of the business (never another business's). */
  get(orgId: string, id: string): Promise<DayOffRequest | null>;
  /** The business's requests of these members, the newest first, at most 200. */
  list(orgId: string, filter: { memberIds: readonly string[]; status?: DayOffStatus }): Promise<DayOffRequest[]>;
  /** Members with an approved, not cancelled day off on `date`. */
  onLeave(orgId: string, date: string): Promise<string[]>;
}

export const DAY_OFF_REPOSITORY = Symbol('DayOffRepository');
