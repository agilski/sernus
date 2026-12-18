import { Injectable } from '@nestjs/common';
import type { ReviewFacts } from '../../application/access/review-facts.port.js';

/** `REVIEW_FACTS` for every module; the reviews module registers its source at start-up. */
@Injectable()
export class ReviewFactsRegistry implements ReviewFacts {
  #source: ReviewFacts | null = null;

  use(source: ReviewFacts): void {
    if (this.#source) throw new Error('A review facts source is already registered');
    this.#source = source;
  }

  ratingsOf(orgIds: readonly string[]) {
    return this.source().ratingsOf(orgIds);
  }

  bookingRatings(bookingIds: readonly string[]) {
    return this.source().bookingRatings(bookingIds);
  }

  private source(): ReviewFacts {
    if (!this.#source) throw new Error('No review facts source registered');
    return this.#source;
  }
}
