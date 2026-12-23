import { Inject, Injectable } from '@nestjs/common';
import type { AdminFlaggedReview, AdminReviewDecisionRequest, AdminReviewFilter } from '@sernus/contracts';
import type { AdminAuditRecord } from '../../../shared/application/admin-audit.port.js';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { ConflictError, NotFoundError } from '../../../shared/domain/errors.js';
import { newId } from '../../../shared/domain/id.js';
import type { Review, SernusDecision } from '../domain/review.js';
import { REVIEW_PEOPLE, REVIEW_PROVIDERS, REVIEW_REPOSITORY, type ReviewPeople, type ReviewProviders, type ReviewRepository } from './ports/review.ports.js';
import { flagStatus } from './reviews.js';

const QUEUE_LIMIT = 200;
const iso = (d: Date | null) => (d ? d.toISOString() : null);
type Decide = 'ask' | 'hide' | 'keep' | 'unhide';
const ACTIONS: Record<Decide, string> = { ask: 'review.asked', hide: 'review.hidden', keep: 'review.kept', unhide: 'review.unhidden' };

/**
 * S01 Reviews (roadmap 13.3): the queue of flagged reviews and Sernus's decisions. Hide, keep, or
 * ask the customer (7 days to edit or delete), and show a hidden review again. Each decision is at
 * the review version Sernus saw, may carry a note for each side, and goes in the admin log (ids and
 * the reason code only) in the same transaction; both sides are told through `ReviewFlagDecided`.
 */
@Injectable()
export class AdminReviewsUseCase {
  constructor(
    @Inject(REVIEW_REPOSITORY) private readonly reviews: ReviewRepository,
    @Inject(REVIEW_PEOPLE) private readonly people: ReviewPeople,
    @Inject(REVIEW_PROVIDERS) private readonly providers: ReviewProviders,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async list(filter: AdminReviewFilter): Promise<AdminFlaggedReview[]> {
    return this.views(await this.reviews.flagged({ status: filter.status, limit: QUEUE_LIMIT }));
  }

  async get(reviewId: string): Promise<AdminFlaggedReview> {
    return (await this.views([await this.flaggedReview(reviewId)]))[0]!;
  }

  ask(adminId: string, reviewId: string, body: AdminReviewDecisionRequest) {
    return this.decide('ask', adminId, reviewId, body);
  }

  hide(adminId: string, reviewId: string, body: AdminReviewDecisionRequest) {
    return this.decide('hide', adminId, reviewId, body);
  }

  keep(adminId: string, reviewId: string, body: AdminReviewDecisionRequest) {
    return this.decide('keep', adminId, reviewId, body);
  }

  unhide(adminId: string, reviewId: string, body: AdminReviewDecisionRequest) {
    return this.decide('unhide', adminId, reviewId, body);
  }

  private async decide(what: Decide, adminId: string, reviewId: string, body: AdminReviewDecisionRequest): Promise<AdminFlaggedReview> {
    const review = await this.flaggedReview(reviewId);
    if (review.snapshot().version !== body.version) throw changed();
    const now = this.clock.now();
    const decision: SernusDecision = { actionId: newId(), adminId, customerNote: body.customerNote, providerNote: body.providerNote, now };
    review[what](decision);
    const flag = review.snapshot().flag!;
    const audit: AdminAuditRecord[] = [{ adminId, action: ACTIONS[what], targetType: 'review', targetId: reviewId, details: { flagId: flag.id, reason: flag.reason }, at: now }];
    if (!(await this.reviews.save(review, audit))) throw changed();
    return this.get(reviewId);
  }

  private async flaggedReview(reviewId: string): Promise<Review> {
    const review = await this.reviews.get(reviewId);
    if (!review?.snapshot().flag) throw new NotFoundError('No flagged review with this id');
    return review;
  }

  private async views(found: readonly Review[]): Promise<AdminFlaggedReview[]> {
    const rows = found.map((r) => r.snapshot());
    const [businesses, customers] = await Promise.all([
      this.providers.namesOf([...new Set(rows.map((r) => r.orgId))]),
      this.people.namesOf([...new Set(rows.map((r) => r.customerId))]),
    ]);
    return rows.map((r) => {
      const flag = r.flag!;
      return {
        reviewId: r.id,
        version: r.version,
        bookingId: r.bookingId,
        orgId: r.orgId,
        businessName: businesses.get(r.orgId) ?? null,
        customerId: r.customerId,
        customerName: customers.get(r.customerId) ?? null,
        rating: r.rating,
        comment: r.comment,
        serviceTitle: r.serviceTitle,
        postedAt: r.postedAt.toISOString(),
        editedAt: iso(r.editedAt),
        hidden: r.hiddenAt !== null,
        reply: r.reply ? { text: r.reply.text, at: r.reply.at.toISOString(), editedAt: iso(r.reply.editedAt) } : null,
        flag: {
          id: flag.id,
          reason: flag.reason,
          note: flag.note,
          flaggedBy: flag.by,
          at: flag.at.toISOString(),
          status: flagStatus(flag),
          askedUntil: flag.decision === null ? iso(flag.askedUntil) : null,
          editedSinceAsked: flag.askedAt !== null && r.editedAt !== null && r.editedAt > flag.askedAt,
          decidedAt: iso(flag.decidedAt),
        },
        actions: flag.actions.map((a) => ({ action: a.action, adminId: a.adminId, customerNote: a.customerNote, providerNote: a.providerNote, at: a.at.toISOString() })),
      };
    });
  }
}

const changed = () => new ConflictError('This review changed meanwhile; reload it');
