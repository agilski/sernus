/**
 * What other modules may ask about trips without importing the tracking module (which imports
 * providers): the provider profile's On-time rate. The tracking module fills it in.
 */
export interface TripFacts {
  /**
   * The business's trips that reached the job (ended with On progress), and how many of them never
   * got the Running late flag (owner decided 2027-02-13).
   */
  arrivalsOf(orgId: string): Promise<{ trips: number; onTime: number }>;
}

export const TRIP_FACTS = Symbol('TripFacts');
