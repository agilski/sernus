import type { ReviewStarsFilter } from '@sernus/contracts';
import type { Review, ReviewableBooking } from '../../domain/review.js';

/** A page of a business's reviews, newest first (posted time, then id), after the previous page's last one. */
export interface ReviewPageQuery {
  orgId: string;
  stars: ReviewStarsFilter;
  /** Leave out reviews Sernus hid (the public list). */
  visibleOnly: boolean;
  after?: { postedAt: Date; id: string };
  limit: number;
}

/** Visible reviews of a business: how many per star. */
export type StarCounts = Record<1 | 2 | 3 | 4 | 5, number>;

/** Reviews with their latest flag; every write puts the aggregate's events in the outbox in the same transaction. */
export interface ReviewRepository {
  /** False when the booking already has a review. */
  create(review: Review): Promise<boolean>;
  get(id: string): Promise<Review | null>;
  ofBooking(bookingId: string): Promise<Review | null>;
  /** The change, only if the review is still at the version loaded; false otherwise. A new flag is added. */
  save(review: Review): Promise<boolean>;
  /** Deletes it with its flags, only if still at the version loaded; false otherwise. */
  remove(review: Review): Promise<boolean>;
  page(query: ReviewPageQuery): Promise<Review[]>;
  /** Visible reviews per star of each business (businesses with none left out). */
  starCounts(orgIds: readonly string[]): Promise<Map<string, StarCounts>>;
  /** The stars of these bookings' reviews (hidden ones too: the customer still sees what they gave). */
  bookingRatings(bookingIds: readonly string[]): Promise<Map<string, number>>;
}
export const REVIEW_REPOSITORY = Symbol('ReviewRepository');

/** Booking's ReviewableBookings. */
export interface ReviewBookings {
  get(bookingId: string): Promise<ReviewableBooking | null>;
}
export const REVIEW_BOOKINGS = Symbol('ReviewBookings');

/** Identity's account names (full names; reviews shorten them to "Tara W."). */
export interface ReviewPeople {
  namesOf(userIds: readonly string[]): Promise<Map<string, string | null>>;
}
export const REVIEW_PEOPLE = Symbol('ReviewPeople');

/** Providers' directory: only a live business shows its reviews to customers. */
export interface ReviewProviders {
  isLive(orgId: string): Promise<boolean>;
}
export const REVIEW_PROVIDERS = Symbol('ReviewProviders');
