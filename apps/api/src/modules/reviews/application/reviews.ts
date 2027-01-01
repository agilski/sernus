import { Inject, Injectable } from '@nestjs/common';
import {
  Id,
  REVIEW_HIGHLIGHT_MIN_STARS,
  REVIEW_HIGHLIGHTS,
  reviewAuthorName,
  reviewEditableUntil,
  reviewOpenUntil,
  type EditReviewRequest,
  type FlagReviewRequest,
  type MyReview,
  type MyReviewState,
  type PostReviewRequest,
  type ProviderReview,
  type ProviderReviewPage,
  type ProviderReviewsQuery,
  type PublicReview,
  type PublicReviewPage,
  type RatingSummary,
  type ReviewReplyRequest,
  type ReviewFlagStatus,
  type ReviewHighlights,
  type ReviewSummary,
} from '@sernus/contracts';
import type { AuthUser } from '../../../shared/application/auth-user.js';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { ConflictError, NotFoundError, RuleViolationError } from '../../../shared/domain/errors.js';
import { newId } from '../../../shared/domain/id.js';
import { Review, type ReviewFlag, type ReviewMember, type ReviewProps } from '../domain/review.js';
import {
  REVIEW_BOOKINGS,
  REVIEW_PEOPLE,
  REVIEW_PROVIDERS,
  REVIEW_REPOSITORY,
  type ReviewBookings,
  type ReviewPeople,
  type ReviewProviders,
  type ReviewRepository,
  type StarCounts,
} from './ports/review.ports.js';

const MANAGERS = new Set(['owner', 'admin']);
/** How many of the newest candidates Home's pick looks through. */
const HIGHLIGHT_CANDIDATES = 50;
const NO_STARS: StarCounts = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };

/** Opaque page cursors: the last review's posting time and id. */
const encodeCursor = (r: { postedAt: Date; id: string }) => Buffer.from(`${r.postedAt.toISOString()}|${r.id}`).toString('base64url');
const decodeCursor = (cursor: string): { postedAt: Date; id: string } => {
  const [iso, id, ...rest] = Buffer.from(cursor, 'base64url').toString('utf8').split('|');
  const postedAt = new Date(iso ?? '');
  if (rest.length > 0 || Number.isNaN(postedAt.getTime()) || postedAt.toISOString() !== iso || !Id.safeParse(id).success) {
    throw new RuleViolationError('INVALID_CURSOR', 'This page link is not valid; load the list again');
  }
  return { postedAt, id: id! };
};

/** The average to one decimal (null with no reviews), the count and the breakdown. */
export function summaryOf(stars: StarCounts | undefined): ReviewSummary {
  const s = stars ?? NO_STARS;
  const count = s[1] + s[2] + s[3] + s[4] + s[5];
  const sum = s[1] + 2 * s[2] + 3 * s[3] + 4 * s[4] + 5 * s[5];
  return { average: count === 0 ? null : Math.round((sum / count) * 10) / 10, count, breakdown: { 5: s[5], 4: s[4], 3: s[3], 2: s[2], 1: s[1] } };
}

const iso = (d: Date | null) => (d ? d.toISOString() : null);

/** Sernus's decision, or waiting (asked while the customer has their 7 days). */
export const flagStatus = (flag: ReviewFlag): ReviewFlagStatus => flag.decision ?? (flag.askedAt ? 'asked' : 'waiting');
const conflict = () => new ConflictError('This review changed meanwhile; reload it');

/**
 * Reviews (roadmap 11.1): the customer's review of a Completed booking, the public list with its
 * summary, and the team's list where the Owner or an Admin replies and flags. Bookings come from
 * booking's ReviewableBookings, names from identity, whether the business is live from providers.
 */
@Injectable()
export class ReviewsUseCase {
  constructor(
    @Inject(REVIEW_REPOSITORY) private readonly reviews: ReviewRepository,
    @Inject(REVIEW_BOOKINGS) private readonly bookings: ReviewBookings,
    @Inject(REVIEW_PEOPLE) private readonly people: ReviewPeople,
    @Inject(REVIEW_PROVIDERS) private readonly providers: ReviewProviders,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  // Customer

  async mine(user: AuthUser, bookingId: string): Promise<MyReviewState> {
    const booking = await this.ownBooking(user, bookingId);
    const review = await this.reviews.ofBooking(bookingId);
    if (review) return { openUntil: null, review: this.myView(review) };
    const until = booking.status === 'completed' && booking.completedAt ? reviewOpenUntil(booking.completedAt) : null;
    return { openUntil: until && this.clock.now() <= until ? until.toISOString() : null, review: null };
  }

  async post(user: AuthUser, bookingId: string, body: PostReviewRequest): Promise<MyReview> {
    const booking = await this.ownBooking(user, bookingId);
    if (await this.reviews.ofBooking(bookingId)) throw exists();
    const review = Review.post({ id: newId(), booking, by: user.userId, rating: body.rating, comment: body.comment, now: this.clock.now() });
    if (!(await this.reviews.create(review))) throw exists();
    return this.myView(review);
  }

  async edit(user: AuthUser, bookingId: string, body: EditReviewRequest): Promise<MyReview> {
    const review = await this.ownReview(user, bookingId);
    review.edit({ by: user.userId, rating: body.rating, comment: body.comment, now: this.clock.now() });
    if (!(await this.reviews.save(review))) throw conflict();
    return this.myView((await this.reviews.get(review.snapshot().id))!);
  }

  async remove(user: AuthUser, bookingId: string): Promise<void> {
    const review = await this.ownReview(user, bookingId);
    review.delete({ by: user.userId, now: this.clock.now() });
    if (!(await this.reviews.remove(review))) throw conflict();
  }

  // Anyone

  /**
   * What customers say on Home (owner decided 2027-02-16): the newest 4–5 star review with a comment
   * of each live business, three businesses, or nothing while fewer than three have one.
   */
  async highlights(): Promise<ReviewHighlights> {
    const candidates = (await this.reviews.highlightCandidates({ minStars: REVIEW_HIGHLIGHT_MIN_STARS, limit: HIGHLIGHT_CANDIDATES })).map((r) => r.snapshot());
    const picked: ReviewProps[] = [];
    const seen = new Set<string>();
    for (const r of candidates) {
      if (picked.length === REVIEW_HIGHLIGHTS) break;
      if (seen.has(r.orgId) || !r.comment) continue;
      seen.add(r.orgId);
      if (await this.providers.isLive(r.orgId)) picked.push(r);
    }
    if (picked.length < REVIEW_HIGHLIGHTS) return { items: [] };
    const names = await this.namesOf(picked);
    return { items: picked.map((r) => ({ id: r.id, rating: r.rating, comment: r.comment!, authorName: reviewAuthorName(names.get(r.customerId) ?? null) })) };
  }

  async publicList(orgId: string, q: ProviderReviewsQuery): Promise<PublicReviewPage> {
    if (!(await this.providers.isLive(orgId))) throw new NotFoundError('No such provider');
    const [{ rows, nextCursor }, stars] = await Promise.all([this.page(orgId, q, true), this.reviews.starCounts([orgId])]);
    const names = await this.namesOf(rows);
    return { summary: summaryOf(stars.get(orgId)), items: rows.map((r) => this.publicView(r, names)), nextCursor };
  }

  // Provider team

  /** Every member reads it; only the Owner and Admins may reply or flag. */
  async teamList(member: ReviewMember, q: ProviderReviewsQuery): Promise<ProviderReviewPage> {
    const [{ rows, nextCursor }, stars] = await Promise.all([this.page(member.orgId, q, false), this.reviews.starCounts([member.orgId])]);
    const names = await this.namesOf(rows);
    return { summary: summaryOf(stars.get(member.orgId)), items: rows.map((r) => this.teamView(Review.restore(r), member, names)), nextCursor };
  }

  reply(member: ReviewMember, reviewId: string, body: ReviewReplyRequest): Promise<ProviderReview> {
    return this.change(member, reviewId, (review, now) => review.reply({ member, text: body.text, now }));
  }

  editReply(member: ReviewMember, reviewId: string, body: ReviewReplyRequest): Promise<ProviderReview> {
    return this.change(member, reviewId, (review, now) => review.editReply({ member, text: body.text, now }));
  }

  deleteReply(member: ReviewMember, reviewId: string): Promise<ProviderReview> {
    return this.change(member, reviewId, (review, now) => review.deleteReply({ member, now }));
  }

  flag(member: ReviewMember, reviewId: string, body: FlagReviewRequest): Promise<ProviderReview> {
    return this.change(member, reviewId, (review, now) => review.flag({ id: newId(), member, reason: body.reason, note: body.note, now }));
  }

  // For other modules (REVIEW_FACTS)

  async ratingsOf(orgIds: readonly string[]): Promise<Map<string, RatingSummary>> {
    const stars = await this.reviews.starCounts(orgIds);
    return new Map([...stars].map(([orgId, s]) => {
      const { average, count } = summaryOf(s);
      return [orgId, { average, count }] as const;
    }));
  }

  bookingRatings(bookingIds: readonly string[]): Promise<Map<string, number>> {
    return this.reviews.bookingRatings(bookingIds);
  }

  private async ownBooking(user: AuthUser, bookingId: string) {
    const booking = await this.bookings.get(bookingId);
    if (!booking || booking.customerId !== user.userId) throw new NotFoundError('Booking not found');
    return booking;
  }

  private async ownReview(user: AuthUser, bookingId: string): Promise<Review> {
    const review = await this.reviews.ofBooking(bookingId);
    if (!review || review.snapshot().customerId !== user.userId) throw new NotFoundError('No review of this booking');
    return review;
  }

  private async change(member: ReviewMember, reviewId: string, act: (review: Review, now: Date) => void): Promise<ProviderReview> {
    const review = await this.reviews.get(reviewId);
    if (!review || review.snapshot().orgId !== member.orgId) throw new NotFoundError('No such review');
    act(review, this.clock.now());
    if (!(await this.reviews.save(review))) throw conflict();
    const saved = (await this.reviews.get(reviewId))!;
    return this.teamView(saved, member, await this.namesOf([saved.snapshot()]));
  }

  private async page(orgId: string, q: ProviderReviewsQuery, visibleOnly: boolean) {
    const after = q.cursor === undefined ? undefined : decodeCursor(q.cursor);
    const found = (await this.reviews.page({ orgId, stars: q.stars, visibleOnly, after, limit: q.limit + 1 })).map((r) => r.snapshot());
    const rows = found.slice(0, q.limit);
    return { rows, nextCursor: found.length > q.limit ? encodeCursor(rows.at(-1)!) : null };
  }

  private namesOf(rows: readonly Pick<ReviewProps, 'customerId'>[]) {
    return this.people.namesOf([...new Set(rows.map((r) => r.customerId))]);
  }

  private publicView(r: ReviewProps, names: Map<string, string | null>): PublicReview {
    return {
      id: r.id,
      rating: r.rating,
      comment: r.comment,
      authorName: reviewAuthorName(names.get(r.customerId) ?? null),
      serviceTitle: r.serviceTitle,
      postedAt: r.postedAt.toISOString(),
      edited: r.editedAt !== null,
      reply: r.reply ? { text: r.reply.text, at: r.reply.at.toISOString(), editedAt: iso(r.reply.editedAt) } : null,
    };
  }

  private teamView(review: Review, member: ReviewMember, names: Map<string, string | null>): ProviderReview {
    const r = review.snapshot();
    const manager = MANAGERS.has(member.role);
    const flag = r.flag
      ? {
          reason: r.flag.reason,
          at: r.flag.at.toISOString(),
          status: flagStatus(r.flag),
          askedUntil: r.flag.decision === null ? iso(r.flag.askedUntil) : null,
          sernusNote: r.flag.actions.at(-1)?.providerNote ?? null,
        }
      : null;
    return {
      ...this.publicView(r, names),
      bookingId: r.bookingId,
      hidden: r.hiddenAt !== null,
      reply: r.reply ? { text: r.reply.text, at: r.reply.at.toISOString(), editedAt: iso(r.reply.editedAt), editableUntil: reviewEditableUntil(r.reply.at).toISOString() } : null,
      flag,
      canReply: manager && r.hiddenAt === null && r.reply === null,
      canFlag: manager && review.canFlag(),
    };
  }

  private myView(review: Review): MyReview {
    const r = review.snapshot();
    const last = r.flag?.actions.at(-1);
    return {
      id: r.id,
      bookingId: r.bookingId,
      rating: r.rating,
      comment: r.comment,
      postedAt: r.postedAt.toISOString(),
      editedAt: iso(r.editedAt),
      editableUntil: review.editableUntil().toISOString(),
      hidden: r.hiddenAt !== null,
      reply: r.reply ? { text: r.reply.text, at: r.reply.at.toISOString(), editedAt: iso(r.reply.editedAt) } : null,
      sernus:
        r.flag && last
          ? { action: last.action, reason: r.flag.reason, note: last.customerNote, at: last.at.toISOString(), askedUntil: r.flag.decision === null ? iso(r.flag.askedUntil) : null }
          : null,
    };
  }
}

const exists = () => new RuleViolationError('REVIEW_EXISTS', 'You already reviewed this booking');
