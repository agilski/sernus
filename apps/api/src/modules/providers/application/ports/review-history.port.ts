import type { ReviewRecord } from '../../domain/review-history.js';

/** The review history (`provider_reviews`); the repository writes it from review events on save. */
export interface ReviewHistory {
  /** Oldest first. */
  history(orgId: string): Promise<ReviewRecord[]>;
}

export const REVIEW_HISTORY = Symbol('ReviewHistory');
