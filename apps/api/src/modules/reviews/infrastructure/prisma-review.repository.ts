import { Injectable } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client.js';
import { OutboxWriter } from '../../../shared/infrastructure/outbox/outbox.writer.js';
import { PrismaTransactions } from '../../../shared/infrastructure/prisma/prisma-transactions.js';
import type { ReviewPageQuery, ReviewRepository, StarCounts } from '../application/ports/review.ports.js';
import { Review } from '../domain/review.js';

const withLatestFlag = { flags: { orderBy: [{ createdAt: 'desc' as const }, { id: 'desc' as const }], take: 1 } };
type Row = Prisma.ReviewGetPayload<{ include: typeof withLatestFlag }>;

/** reviews_booking_id_key: the booking already has a review (a concurrent post). */
const isTaken = (error: unknown) => error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';

const toReview = (r: Row) => {
  const flag = r.flags[0];
  return Review.restore({
    id: r.id,
    bookingId: r.bookingId,
    orgId: r.orgId,
    customerId: r.customerId,
    serviceTitle: r.serviceTitle,
    rating: r.rating,
    comment: r.comment,
    postedAt: r.postedAt,
    editedAt: r.editedAt,
    reply: r.reply !== null && r.replyBy !== null && r.repliedAt !== null ? { text: r.reply, by: r.replyBy, at: r.repliedAt, editedAt: r.replyEditedAt } : null,
    flag: flag ? { id: flag.id, reason: flag.reason, note: flag.note, by: flag.flaggedBy, at: flag.createdAt, decision: flag.decision, decidedAt: flag.decidedAt } : null,
    hiddenAt: r.hiddenAt,
    version: r.version,
  });
};

const STARS: Record<Exclude<ReviewPageQuery['stars'], 'all'>, Prisma.IntFilter> = { 5: { equals: 5 }, 4: { equals: 4 }, '3_and_below': { lte: 3 } };

/** reviews.reviews and reviews.review_flags; each write and its events (outbox) in one transaction. */
@Injectable()
export class PrismaReviewRepository implements ReviewRepository {
  constructor(
    private readonly tx: PrismaTransactions,
    private readonly outbox: OutboxWriter,
  ) {}

  async create(review: Review) {
    const s = review.snapshot();
    try {
      await this.tx.run(async () => {
        await this.tx.client.review.create({
          data: {
            id: s.id,
            bookingId: s.bookingId,
            orgId: s.orgId,
            customerId: s.customerId,
            serviceTitle: s.serviceTitle,
            rating: s.rating,
            comment: s.comment,
            postedAt: s.postedAt,
            version: s.version,
          },
        });
        await this.outbox.append(this.tx.client, review.pullEvents());
      });
      return true;
    } catch (error) {
      if (isTaken(error)) return false;
      throw error;
    }
  }

  async get(id: string) {
    const row = await this.tx.client.review.findUnique({ where: { id }, include: withLatestFlag });
    return row ? toReview(row) : null;
  }

  async ofBooking(bookingId: string) {
    const row = await this.tx.client.review.findUnique({ where: { bookingId }, include: withLatestFlag });
    return row ? toReview(row) : null;
  }

  async save(review: Review) {
    const s = review.snapshot();
    return this.tx.run(async () => {
      const moved = await this.tx.client.review.updateMany({
        where: { id: s.id, version: s.version },
        data: {
          rating: s.rating,
          comment: s.comment,
          editedAt: s.editedAt,
          reply: s.reply?.text ?? null,
          replyBy: s.reply?.by ?? null,
          repliedAt: s.reply?.at ?? null,
          replyEditedAt: s.reply?.editedAt ?? null,
          version: { increment: 1 },
        },
      });
      if (moved.count !== 1) return false;
      // A new flag (flags never change here; Sernus decides them in 13.3).
      if (s.flag) {
        await this.tx.client.reviewFlag.createMany({
          data: [{ id: s.flag.id, reviewId: s.id, orgId: s.orgId, reason: s.flag.reason, note: s.flag.note, flaggedBy: s.flag.by, createdAt: s.flag.at }],
          skipDuplicates: true,
        });
      }
      await this.outbox.append(this.tx.client, review.pullEvents());
      return true;
    });
  }

  async remove(review: Review) {
    const s = review.snapshot();
    return this.tx.run(async () => {
      const gone = await this.tx.client.review.deleteMany({ where: { id: s.id, version: s.version } });
      if (gone.count !== 1) return false;
      await this.outbox.append(this.tx.client, review.pullEvents());
      return true;
    });
  }

  async page(q: ReviewPageQuery) {
    const where: Prisma.ReviewWhereInput = {
      orgId: q.orgId,
      ...(q.stars === 'all' ? {} : { rating: STARS[q.stars] }),
      ...(q.visibleOnly ? { hiddenAt: null } : {}),
      ...(q.after ? { OR: [{ postedAt: { lt: q.after.postedAt } }, { postedAt: q.after.postedAt, id: { lt: q.after.id } }] } : {}),
    };
    const rows = await this.tx.client.review.findMany({ where, include: withLatestFlag, orderBy: [{ postedAt: 'desc' }, { id: 'desc' }], take: q.limit });
    return rows.map(toReview);
  }

  async starCounts(orgIds: readonly string[]) {
    const out = new Map<string, StarCounts>();
    if (orgIds.length === 0) return out;
    const groups = await this.tx.client.review.groupBy({ by: ['orgId', 'rating'], where: { orgId: { in: [...orgIds] }, hiddenAt: null }, _count: { _all: true } });
    for (const g of groups) {
      const counts = out.get(g.orgId) ?? { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
      counts[g.rating as keyof StarCounts] = g._count._all;
      out.set(g.orgId, counts);
    }
    return out;
  }

  async bookingRatings(bookingIds: readonly string[]) {
    if (bookingIds.length === 0) return new Map<string, number>();
    const rows = await this.tx.client.review.findMany({ where: { bookingId: { in: [...bookingIds] } }, select: { bookingId: true, rating: true } });
    return new Map(rows.map((r) => [r.bookingId, r.rating] as const));
  }
}
