import type { ProviderAvailability, TimeOfDayFilter } from '@sernus/contracts';
import type { AvailabilitySummary, When } from '../../../scheduling/application/availability.service.js';

export type { AvailabilitySummary, When };

/** What discovery needs from the scheduling module (its exported AvailabilityService). */
export interface AvailabilityPort {
  /** Card and profile availability for many businesses at once, by org id. */
  summaries(orgIds: readonly string[], filter: { when?: When; timeOfDay?: TimeOfDayFilter }): Promise<Map<string, AvailabilitySummary>>;
  /** The booking form's days and free slots; null for a business it doesn't know. */
  daysFor(orgId: string, query: { from?: string; days: number; hours?: number }): Promise<ProviderAvailability | null>;
}

export const AVAILABILITY = Symbol('AvailabilityPort');
