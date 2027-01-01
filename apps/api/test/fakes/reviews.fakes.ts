import type { RatingSummary } from '@sernus/contracts';
import type { ReviewFacts } from '../../src/shared/application/access/review-facts.port.js';
import type { AdminAuditRecord } from '../../src/shared/application/admin-audit.port.js';
import type { DomainEvent } from '../../src/shared/domain/domain-event.js';
import type { ReviewBookings, ReviewPageQuery, ReviewPeople, ReviewProviders, ReviewRepository, StarCounts } from '../../src/modules/reviews/application/ports/review.ports.js';
import { Review, type ReviewableBooking, type ReviewProps } from '../../src/modules/reviews/domain/review.js';

/** REVIEW_FACTS with set answers. */
export class FakeReviewFacts implements ReviewFacts {
  ratings = new Map<string, RatingSummary>();
  bookings = new Map<string, number>();

  async ratingsOf(orgIds: readonly string[]) {
    return new Map(orgIds.flatMap((id) => (this.ratings.has(id) ? [[id, this.ratings.get(id)!] as const] : [])));
  }

  async bookingRatings(bookingIds: readonly string[]) {
    return new Map(bookingIds.flatMap((id) => (this.bookings.has(id) ? [[id, this.bookings.get(id)!] as const] : [])));
  }
}

/** Reviews in memory, version-checked like the Prisma repository; written events kept in `events`. */
export class InMemoryReviews implements ReviewRepository {
  rows = new Map<string, ReviewProps>();
  events: DomainEvent[] = [];
  audits: AdminAuditRecord[] = [];

  async create(review: Review) {
    const r = review.snapshot();
    if ([...this.rows.values()].some((x) => x.bookingId === r.bookingId)) return false;
    this.rows.set(r.id, { ...r });
    this.events.push(...review.pullEvents());
    return true;
  }

  async get(id: string) {
    const r = this.rows.get(id);
    return r ? Review.restore(r) : null;
  }

  async ofBooking(bookingId: string) {
    const r = [...this.rows.values()].find((x) => x.bookingId === bookingId);
    return r ? Review.restore(r) : null;
  }

  async save(review: Review, audit: readonly AdminAuditRecord[] = []) {
    const r = review.snapshot();
    if (this.rows.get(r.id)?.version !== r.version) return false;
    this.rows.set(r.id, { ...r, version: r.version + 1 });
    this.events.push(...review.pullEvents());
    this.audits.push(...audit);
    return true;
  }

  async flagged(q: { status: 'waiting' | 'decided'; limit: number }) {
    const rows = [...this.rows.values()].filter((r) => r.flag && (q.status === 'waiting' ? r.flag.decision === null : r.flag.decision !== null));
    const key = (r: ReviewProps) => (q.status === 'waiting' ? r.flag!.at.getTime() : -r.flag!.decidedAt!.getTime());
    return rows.sort((a, b) => key(a) - key(b)).slice(0, q.limit).map((r) => Review.restore(r));
  }


  async remove(review: Review) {
    const r = review.snapshot();
    if (this.rows.get(r.id)?.version !== r.version) return false;
    this.rows.delete(r.id);
    this.events.push(...review.pullEvents());
    return true;
  }

  async page(q: ReviewPageQuery) {
    const match = (rating: number) => (q.stars === 'all' ? true : q.stars === '3_and_below' ? rating <= 3 : rating === Number(q.stars));
    const newer = (a: ReviewProps, b: { postedAt: Date; id: string }) => a.postedAt > b.postedAt || (a.postedAt.getTime() === b.postedAt.getTime() && a.id > b.id);
    return [...this.rows.values()]
      .filter((r) => r.orgId === q.orgId && match(r.rating) && (!q.visibleOnly || !r.hiddenAt) && (!q.after || newer(q.after as ReviewProps, r)))
      .sort((a, b) => (newer(a, b) ? -1 : 1))
      .slice(0, q.limit)
      .map((r) => Review.restore(r));
  }

  async highlightCandidates(q: { minStars: number; limit: number }) {
    return [...this.rows.values()]
      .filter((r) => !r.hiddenAt && r.rating >= q.minStars && r.comment && !(r.flag && r.flag.decision === null))
      .sort((a, b) => b.postedAt.getTime() - a.postedAt.getTime() || (a.id < b.id ? 1 : -1))
      .slice(0, q.limit)
      .map((r) => Review.restore(r));
  }

  async starCounts(orgIds: readonly string[]) {
    const out = new Map<string, StarCounts>();
    for (const r of this.rows.values()) {
      if (!orgIds.includes(r.orgId) || r.hiddenAt) continue;
      const counts = out.get(r.orgId) ?? { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
      counts[r.rating as 1 | 2 | 3 | 4 | 5] += 1;
      out.set(r.orgId, counts);
    }
    return out;
  }

  async bookingRatings(bookingIds: readonly string[]) {
    return new Map([...this.rows.values()].filter((r) => bookingIds.includes(r.bookingId)).map((r) => [r.bookingId, r.rating] as const));
  }
}

export class FakeReviewBookings implements ReviewBookings {
  rows = new Map<string, ReviewableBooking>();

  async get(bookingId: string) {
    return this.rows.get(bookingId) ?? null;
  }
}

export class FakeReviewPeople implements ReviewPeople {
  names = new Map<string, string | null>();

  async namesOf(userIds: readonly string[]) {
    return new Map(userIds.map((id) => [id, this.names.get(id) ?? null] as const));
  }
}

export class FakeReviewProviders implements ReviewProviders {
  live = new Set<string>();
  names = new Map<string, string | null>();

  async isLive(orgId: string) {
    return this.live.has(orgId);
  }

  async namesOf(orgIds: readonly string[]) {
    return new Map(orgIds.map((id) => [id, this.names.get(id) ?? null] as const));
  }
}
