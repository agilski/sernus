import { beforeEach, describe, expect, it } from 'vitest';
import type { ProviderMemberRole } from '@sernus/contracts';
import { FakeReviewBookings, FakeReviewPeople, FakeReviewProviders, InMemoryReviews } from '../../../../test/fakes/reviews.fakes.js';
import { ConflictError, NotFoundError, RuleViolationError } from '../../../shared/domain/errors.js';
import { Review } from '../domain/review.js';
import { ReviewsUseCase } from './reviews.js';

const ORG = '0190a000-0000-7000-8000-0000000000aa';
const OTHER_ORG = '0190a000-0000-7000-8000-0000000000ab';
const CUSTOMER = '0190a000-0000-7000-8000-000000000c01';
const OTHER_CUSTOMER = '0190a000-0000-7000-8000-000000000c02';
const OWNER = '0190a000-0000-7000-8000-000000000a01';
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const completedAt = new Date('2026-12-20T03:00:00Z');
const id = (n: number) => `0190a000-0000-7000-8000-${String(n).padStart(12, '0')}`;

let reviews: InMemoryReviews;
let bookings: FakeReviewBookings;
let people: FakeReviewPeople;
let providers: FakeReviewProviders;
let now: Date;
let useCase: ReviewsUseCase;

const customer = (userId = CUSTOMER) => ({ userId, kind: 'customer' as const, sessionId: id(501) });
const member = (role: ProviderMemberRole = 'owner', orgId = ORG) => ({ userId: OWNER, orgId, role });
const booking = (n: number, over: { customerId?: string; status?: 'completed' | 'finished'; orgId?: string; completedAt?: Date } = {}) => {
  bookings.rows.set(id(n), {
    id: id(n),
    orgId: over.orgId ?? ORG,
    customerId: over.customerId ?? CUSTOMER,
    status: over.status ?? 'completed',
    serviceTitle: 'AC cleaning',
    completedAt: over.status === 'finished' ? null : (over.completedAt ?? completedAt),
  });
  return id(n);
};
/** A review posted straight into the store (for list tests). */
const seed = (n: number, rating: number, postedAt: Date, over: { orgId?: string; hidden?: boolean; customerId?: string } = {}) => {
  const b = booking(n, { orgId: over.orgId, customerId: over.customerId });
  const review = Review.post({ id: id(1000 + n), booking: bookings.rows.get(b)!, by: over.customerId ?? CUSTOMER, rating, comment: `Review ${n}`, now: postedAt });
  reviews.rows.set(id(1000 + n), { ...review.snapshot(), hiddenAt: over.hidden ? postedAt : null });
  return id(1000 + n);
};

beforeEach(() => {
  reviews = new InMemoryReviews();
  bookings = new FakeReviewBookings();
  people = new FakeReviewPeople();
  people.names.set(CUSTOMER, 'Tara Wijaya');
  providers = new FakeReviewProviders();
  providers.live.add(ORG);
  now = new Date(completedAt.getTime() + HOUR);
  useCase = new ReviewsUseCase(reviews, bookings, people, providers, { now: () => now });
});

describe('the customer’s review of a booking (RV-01 to RV-03)', () => {
  it('a Completed booking can be reviewed for 30 days; then the review shows instead (RV-01, RV-03)', async () => {
    const b = booking(1);
    expect(await useCase.mine(customer(), b)).toEqual({ openUntil: new Date(completedAt.getTime() + 30 * DAY).toISOString(), review: null });

    const posted = await useCase.post(customer(), b, { rating: 5, comment: 'Very tidy' });
    expect(posted).toEqual({
      id: expect.any(String),
      bookingId: b,
      rating: 5,
      comment: 'Very tidy',
      postedAt: now.toISOString(),
      editedAt: null,
      editableUntil: new Date(now.getTime() + DAY).toISOString(),
      hidden: false,
      reply: null,
      sernus: null,
    });
    expect(reviews.events.map((e) => e.type)).toEqual(['ReviewPosted']);
    expect(await useCase.mine(customer(), b)).toEqual({ openUntil: null, review: posted });
  });

  it('is not offered before payment (RV-02) nor after 30 days', async () => {
    const due = booking(1, { status: 'finished' });
    expect((await useCase.mine(customer(), due)).openUntil).toBeNull();
    await expect(useCase.post(customer(), due, { rating: 5, comment: null })).rejects.toMatchObject({ code: 'REVIEW_NOT_OPEN' });

    const old = booking(2);
    now = new Date(completedAt.getTime() + 30 * DAY + 1);
    expect((await useCase.mine(customer(), old)).openUntil).toBeNull();
    await expect(useCase.post(customer(), old, { rating: 5, comment: null })).rejects.toMatchObject({ code: 'REVIEW_WINDOW_CLOSED' });
  });

  it('refuses a second review of the same booking (RV-03)', async () => {
    const b = booking(1);
    await useCase.post(customer(), b, { rating: 5, comment: null });
    await expect(useCase.post(customer(), b, { rating: 1, comment: null })).rejects.toMatchObject({ code: 'REVIEW_EXISTS' });
  });

  it('another customer’s booking is not found', async () => {
    const b = booking(1, { customerId: OTHER_CUSTOMER });
    await expect(useCase.mine(customer(), b)).rejects.toBeInstanceOf(NotFoundError);
    await expect(useCase.post(customer(), b, { rating: 5, comment: null })).rejects.toBeInstanceOf(NotFoundError);
    await expect(useCase.mine(customer(), id(77))).rejects.toBeInstanceOf(NotFoundError);
  });

  it('edits within 1 day; then it is locked', async () => {
    const b = booking(1);
    await useCase.post(customer(), b, { rating: 5, comment: null });
    now = new Date(now.getTime() + 2 * HOUR);
    expect(await useCase.edit(customer(), b, { rating: 3, comment: 'Ok' })).toMatchObject({ rating: 3, comment: 'Ok', editedAt: now.toISOString() });
    now = new Date(now.getTime() + DAY);
    await expect(useCase.edit(customer(), b, { rating: 4, comment: null })).rejects.toMatchObject({ code: 'REVIEW_LOCKED' });
    await expect(useCase.edit(customer(), booking(2), { rating: 4, comment: null })).rejects.toBeInstanceOf(NotFoundError);
  });

  it('a deleted review can be written again while the 30 days last', async () => {
    const b = booking(1);
    await useCase.post(customer(), b, { rating: 1, comment: 'Bad' });
    await useCase.remove(customer(), b);
    expect(await useCase.mine(customer(), b)).toMatchObject({ review: null, openUntil: expect.any(String) });
    expect((await useCase.post(customer(), b, { rating: 4, comment: null })).rating).toBe(4);
    expect(reviews.events.map((e) => e.type)).toEqual(['ReviewPosted', 'ReviewDeleted', 'ReviewPosted']);
  });

  it('loses to a change made meanwhile', async () => {
    const b = booking(1);
    await useCase.post(customer(), b, { rating: 5, comment: null });
    const stale = (await reviews.ofBooking(b))!;
    await useCase.edit(customer(), b, { rating: 4, comment: null });
    stale.edit({ by: CUSTOMER, rating: 1, comment: null, now });
    expect(await reviews.save(stale)).toBe(false);
    const original = reviews.save.bind(reviews);
    reviews.save = async () => false;
    await expect(useCase.edit(customer(), b, { rating: 2, comment: null })).rejects.toBeInstanceOf(ConflictError);
    reviews.save = original;
  });
});

describe('See all reviews (public)', () => {
  it('newest first with the summary and breakdown; hidden ones left out; names shortened', async () => {
    seed(1, 5, new Date('2026-12-21T01:00:00Z'));
    seed(2, 3, new Date('2026-12-22T01:00:00Z'));
    seed(3, 1, new Date('2026-12-23T01:00:00Z'), { hidden: true });
    seed(4, 4, new Date('2026-12-24T01:00:00Z'), { orgId: OTHER_ORG });
    const page = await useCase.publicList(ORG, { stars: 'all', limit: 20 });
    expect(page.summary).toEqual({ average: 4, count: 2, breakdown: { 5: 1, 4: 0, 3: 1, 2: 0, 1: 0 } });
    expect(page.items.map((r) => r.comment)).toEqual(['Review 2', 'Review 1']);
    expect(page.items[0]).toEqual({
      id: id(1002),
      rating: 3,
      comment: 'Review 2',
      authorName: 'Tara W.',
      serviceTitle: 'AC cleaning',
      postedAt: '2026-12-22T01:00:00.000Z',
      edited: false,
      reply: null,
    });
  });

  it('filters by stars and pages with a cursor', async () => {
    for (let n = 1; n <= 5; n += 1) seed(n, n, new Date(Date.UTC(2026, 11, 20 + n)));
    expect((await useCase.publicList(ORG, { stars: '3_and_below', limit: 20 })).items.map((r) => r.rating)).toEqual([3, 2, 1]);
    expect((await useCase.publicList(ORG, { stars: '5', limit: 20 })).items.map((r) => r.rating)).toEqual([5]);
    const first = await useCase.publicList(ORG, { stars: 'all', limit: 2 });
    expect(first.items.map((r) => r.rating)).toEqual([5, 4]);
    const second = await useCase.publicList(ORG, { stars: 'all', limit: 2, cursor: first.nextCursor! });
    expect(second.items.map((r) => r.rating)).toEqual([3, 2]);
    const third = await useCase.publicList(ORG, { stars: 'all', limit: 2, cursor: second.nextCursor! });
    expect([third.items.map((r) => r.rating), third.nextCursor]).toEqual([[1], null]);
    await expect(useCase.publicList(ORG, { stars: 'all', limit: 2, cursor: 'nope' })).rejects.toBeInstanceOf(RuleViolationError);
  });

  it('a business that isn’t live is not found; one with no reviews has no average', async () => {
    await expect(useCase.publicList(OTHER_ORG, { stars: 'all', limit: 20 })).rejects.toBeInstanceOf(NotFoundError);
    expect((await useCase.publicList(ORG, { stars: 'all', limit: 20 })).summary).toEqual({ average: null, count: 0, breakdown: { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 } });
  });

  it('gives other modules the ratings (one decimal) and each booking’s stars', async () => {
    seed(1, 5, new Date('2026-12-21T01:00:00Z'));
    seed(2, 4, new Date('2026-12-22T01:00:00Z'));
    seed(3, 4, new Date('2026-12-23T01:00:00Z'));
    seed(4, 1, new Date('2026-12-24T01:00:00Z'), { hidden: true });
    expect(await useCase.ratingsOf([ORG, OTHER_ORG])).toEqual(new Map([[ORG, { average: 4.3, count: 3 }]]));
    expect(await useCase.bookingRatings([id(1), id(4), id(9)])).toEqual(new Map([[id(1), 5], [id(4), 1]]));
  });
});

describe('the provider’s side (RV-04, RV-05)', () => {
  it('one public reply by the Owner or an Admin shows under the review (RV-04)', async () => {
    const r = seed(1, 2, now);
    const replied = await useCase.reply(member('admin'), r, { text: 'Sorry, we’ll fix it' });
    expect(replied.reply).toEqual({ text: 'Sorry, we’ll fix it', at: now.toISOString(), editedAt: null, editableUntil: new Date(now.getTime() + DAY).toISOString() });
    expect(replied.canReply).toBe(false);
    expect((await useCase.publicList(ORG, { stars: 'all', limit: 20 })).items[0]!.reply).toEqual({ text: 'Sorry, we’ll fix it', at: now.toISOString(), editedAt: null });
    expect((await useCase.mine(customer(), id(1))).review!.reply?.text).toBe('Sorry, we’ll fix it');
    await expect(useCase.reply(member('owner'), r, { text: 'Again' })).rejects.toMatchObject({ code: 'REPLY_EXISTS' });
    expect(reviews.events.map((e) => e.type)).toEqual(['ReviewReplied']);
  });

  it('edits or deletes the reply within 1 day, and writes a new one after a delete', async () => {
    const r = seed(1, 2, now);
    await useCase.reply(member(), r, { text: 'Thanks' });
    expect((await useCase.editReply(member(), r, { text: 'Thank you' })).reply).toMatchObject({ text: 'Thank you' });
    expect((await useCase.deleteReply(member(), r)).reply).toBeNull();
    expect((await useCase.reply(member(), r, { text: 'Hello' })).reply?.text).toBe('Hello');
  });

  it('flags a review: it stays visible, waiting for Sernus (RV-05)', async () => {
    const r = seed(1, 1, now);
    const flagged = await useCase.flag(member(), r, { reason: 'rude_or_threatening', note: null });
    expect(flagged).toMatchObject({ flag: { reason: 'rude_or_threatening', at: now.toISOString(), status: 'waiting' }, canFlag: false, hidden: false });
    expect((await useCase.publicList(ORG, { stars: 'all', limit: 20 })).items).toHaveLength(1);
    expect(reviews.events.at(-1)).toMatchObject({ type: 'ReviewFlagged', payload: { reviewId: r, flagId: reviews.rows.get(r)!.flag!.id } });
    await expect(useCase.flag(member('admin'), r, { reason: 'other', note: null })).rejects.toMatchObject({ code: 'FLAG_WAITING' });
  });

  it('the team list has hidden reviews too, with the flag; operators read it but can’t answer', async () => {
    seed(1, 5, new Date('2026-12-21T01:00:00Z'));
    seed(2, 1, new Date('2026-12-22T01:00:00Z'), { hidden: true });
    const page = await useCase.teamList(member('owner'), { stars: 'all', limit: 20 });
    expect(page.items.map((r) => [r.rating, r.hidden, r.canReply, r.canFlag])).toEqual([
      [1, true, false, false],
      [5, false, true, true],
    ]);
    expect(page.summary.count).toBe(1);
    const asOperator = await useCase.teamList(member('operator'), { stars: 'all', limit: 20 });
    expect(asOperator.items.map((r) => [r.canReply, r.canFlag])).toEqual([
      [false, false],
      [false, false],
    ]);
    await expect(useCase.reply(member('operator'), id(1001), { text: 'x' })).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('another business’s review is not found', async () => {
    const r = seed(1, 5, now, { orgId: OTHER_ORG });
    await expect(useCase.reply(member(), r, { text: 'x' })).rejects.toBeInstanceOf(NotFoundError);
    await expect(useCase.flag(member(), r, { reason: 'other', note: null })).rejects.toBeInstanceOf(NotFoundError);
    await expect(useCase.reply(member(), id(55), { text: 'x' })).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('What customers say on Home: real review highlights', () => {
  const ORG_C = '0190a000-0000-7000-8000-0000000000ac';
  const ORG_D = '0190a000-0000-7000-8000-0000000000ad';
  const day = (n: number) => new Date(completedAt.getTime() + n * DAY);
  const withComment = (reviewId: string, comment: string | null) => reviews.rows.set(reviewId, { ...reviews.rows.get(reviewId)!, comment });

  beforeEach(() => {
    providers.live.add(OTHER_ORG);
    providers.live.add(ORG_C);
  });

  it('gives the newest 4–5 star review with a comment of three live providers, newest first', async () => {
    seed(1, 5, day(1));
    const newestOfOrg = seed(2, 4, day(3));
    const other = seed(3, 5, day(2), { orgId: OTHER_ORG });
    const third = seed(4, 5, day(1), { orgId: ORG_C });

    expect(await useCase.highlights()).toEqual({
      items: [
        { id: newestOfOrg, rating: 4, comment: 'Review 2', authorName: 'Tara W.' },
        { id: other, rating: 5, comment: 'Review 3', authorName: 'Tara W.' },
        { id: third, rating: 5, comment: 'Review 4', authorName: 'Tara W.' },
      ],
    });
  });

  it('gives nothing until three providers have one (the section stays hidden)', async () => {
    seed(1, 5, day(1));
    seed(2, 5, day(2));
    seed(3, 5, day(3), { orgId: OTHER_ORG });

    expect(await useCase.highlights()).toEqual({ items: [] });
  });

  it('leaves out 1–3 stars, no comment, hidden, waiting on Sernus, and businesses not live', async () => {
    seed(1, 5, day(1));
    seed(2, 5, day(1), { orgId: OTHER_ORG });
    seed(3, 3, day(5), { orgId: ORG_C });
    withComment(seed(4, 5, day(5), { orgId: ORG_C }), null);
    seed(5, 5, day(5), { orgId: ORG_C, hidden: true });
    const flagged = seed(6, 5, day(5), { orgId: ORG_C });
    await useCase.flag(member('owner', ORG_C), flagged, { reason: 'other', note: null });
    seed(7, 5, day(5), { orgId: ORG_D });

    expect(await useCase.highlights()).toEqual({ items: [] });
  });
});
