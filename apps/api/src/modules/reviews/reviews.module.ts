import { Module, type OnModuleInit } from '@nestjs/common';
import { CLOCK, systemClock } from '../../shared/application/clock.js';
import { ReviewFactsRegistry } from '../../shared/infrastructure/access/review-facts-registry.js';
import { BookingModule } from '../booking/booking.module.js';
import { IdentityModule } from '../identity/identity.module.js';
import { ProvidersModule } from '../providers/providers.module.js';
import { REVIEW_BOOKINGS, REVIEW_PEOPLE, REVIEW_PROVIDERS, REVIEW_REPOSITORY } from './application/ports/review.ports.js';
import { ReviewsUseCase } from './application/reviews.js';
import { ReviewBookingsAdapter, ReviewPeopleAdapter, ReviewProvidersAdapter } from './infrastructure/adapters.js';
import { PrismaReviewRepository } from './infrastructure/prisma-review.repository.js';
import { ReviewsController } from './presentation/reviews.controller.js';

/**
 * Reviews bounded context (roadmap 11.1).
 * Owns: the customer's review of a Completed booking (stars and an optional comment, within 30 days
 * of completion; edit or delete within 1 day of posting, then it may be written again while the 30
 * days last), the provider's one public reply (Owner or Admin; edit or delete within 1 day of writing
 * it), and flags for Sernus (one waiting at a time; a kept review is flagged again only after the
 * customer edits it; decisions in 13.3). Hidden reviews leave the profile and the rating.
 * Publishes: ReviewPosted, ReviewEdited, ReviewDeleted, ReviewReplied, ReviewFlagged (ids, stars and reason codes only).
 * Postgres schema: reviews.* (reviews, review_flags; no other module reads them).
 * Uses: booking's ReviewableBookings, identity's AccountDirectory (names shown as "Tara W."),
 * providers' ProviderDirectory (only live businesses show reviews).
 * Fills: REVIEW_FACTS (ratings for providers' search and profile, each booking's stars for booking's cards).
 */
@Module({
  imports: [BookingModule, IdentityModule, ProvidersModule],
  controllers: [ReviewsController],
  providers: [
    ReviewsUseCase,
    { provide: CLOCK, useValue: systemClock },
    { provide: REVIEW_REPOSITORY, useClass: PrismaReviewRepository },
    { provide: REVIEW_BOOKINGS, useClass: ReviewBookingsAdapter },
    { provide: REVIEW_PEOPLE, useClass: ReviewPeopleAdapter },
    { provide: REVIEW_PROVIDERS, useClass: ReviewProvidersAdapter },
  ],
})
export class ReviewsModule implements OnModuleInit {
  constructor(
    private readonly facts: ReviewFactsRegistry,
    private readonly reviews: ReviewsUseCase,
  ) {}

  onModuleInit(): void {
    this.facts.use({ ratingsOf: (orgIds) => this.reviews.ratingsOf(orgIds), bookingRatings: (ids) => this.reviews.bookingRatings(ids) });
  }
}
