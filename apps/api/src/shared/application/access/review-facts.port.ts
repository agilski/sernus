import type { RatingSummary } from '@sernus/contracts';

/**
 * What other modules may ask about reviews without importing the reviews module (which imports
 * booking, which imports providers): providers' search and profile (the rating) and booking's
 * customer cards (the stars given). The reviews module fills it in.
 */
export interface ReviewFacts {
  /** Each business's rating from its visible reviews; businesses with none are left out. */
  ratingsOf(orgIds: readonly string[]): Promise<Map<string, RatingSummary>>;
  /** The stars of the reviews these bookings have (bookings without one are left out). */
  bookingRatings(bookingIds: readonly string[]): Promise<Map<string, number>>;
}

export const REVIEW_FACTS = Symbol('ReviewFacts');
