import { beforeEach, describe, expect, it } from 'vitest';
import { FakeReviewBookings, FakeReviewPeople, FakeReviewProviders, InMemoryReviews } from '../../../../test/fakes/reviews.fakes.js';
import { ConflictError, NotFoundError } from '../../../shared/domain/errors.js';
import { Review } from '../domain/review.js';
import { AdminReviewsUseCase } from './admin-reviews.js';
import { ReviewsUseCase } from './reviews.js';

const ORG = '0190a000-0000-7000-8000-0000000000aa';
const CUSTOMER = '0190a000-0000-7000-8000-000000000c01';
const OWNER = '0190a000-0000-7000-8000-000000000a01';
const SERNUS = '0190a000-0000-7000-8000-000000000e01';
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const completedAt = new Date('2026-12-20T03:00:00Z');
const id = (n: number) => `0190a000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const owner = { userId: OWNER, orgId: ORG, role: 'owner' as const };
const customer = { userId: CUSTOMER, kind: 'customer' as const, sessionId: id(501) };
const notes = { customerNote: null, providerNote: null };

let reviews: InMemoryReviews;
let bookings: FakeReviewBookings;
let people: FakeReviewPeople;
let providers: FakeReviewProviders;
let now: Date;
let admin: AdminReviewsUseCase;
let team: ReviewsUseCase;

/** A review of booking `n`, posted an hour after completion and flagged by the Owner an hour later. */
const flagged = async (n: number) => {
  bookings.rows.set(id(n), { id: id(n), orgId: ORG, customerId: CUSTOMER, status: 'completed', serviceTitle: 'AC cleaning', completedAt });
  const review = Review.post({ id: id(1000 + n), booking: bookings.rows.get(id(n))!, by: CUSTOMER, rating: 1, comment: 'Call me on 0812…', now: new Date(completedAt.getTime() + HOUR) });
  reviews.rows.set(id(1000 + n), review.snapshot());
  await team.flag(owner, id(1000 + n), { reason: 'personal_details', note: 'Shares a phone number' });
  return id(1000 + n);
};

beforeEach(() => {
  reviews = new InMemoryReviews();
  bookings = new FakeReviewBookings();
  people = new FakeReviewPeople();
  people.names.set(CUSTOMER, 'Tara Wijaya');
  providers = new FakeReviewProviders();
  providers.live.add(ORG);
  providers.names.set(ORG, 'AC Teknik Jaya');
  now = new Date(completedAt.getTime() + 2 * HOUR);
  const clock = { now: () => now };
  team = new ReviewsUseCase(reviews, bookings, people, providers, clock);
  admin = new AdminReviewsUseCase(reviews, people, providers, clock);
});

describe('S01 Reviews: the flag queue (RV-06)', () => {
  it('lists waiting flags oldest first with the review, the business’s note and names; decided ones apart', async () => {
    const first = await flagged(1);
    now = new Date(now.getTime() + HOUR);
    const second = await flagged(2);
    const queue = await admin.list({ status: 'waiting' });
    expect(queue.map((r) => r.reviewId)).toEqual([first, second]);
    expect(queue[0]).toMatchObject({
      version: 2,
      orgId: ORG,
      businessName: 'AC Teknik Jaya',
      customerId: CUSTOMER,
      customerName: 'Tara Wijaya',
      rating: 1,
      comment: 'Call me on 0812…',
      hidden: false,
      flag: { reason: 'personal_details', note: 'Shares a phone number', flaggedBy: OWNER, status: 'waiting', askedUntil: null, editedSinceAsked: false, decidedAt: null },
      actions: [],
    });

    await admin.keep(SERNUS, first, { version: 2, ...notes });
    expect((await admin.list({ status: 'waiting' })).map((r) => r.reviewId)).toEqual([second]);
    expect((await admin.list({ status: 'decided' })).map((r) => [r.reviewId, r.flag.status])).toEqual([[first, 'kept']]);
  });

  it('a review with no flag is not found', async () => {
    bookings.rows.set(id(9), { id: id(9), orgId: ORG, customerId: CUSTOMER, status: 'completed', serviceTitle: 'AC cleaning', completedAt });
    reviews.rows.set(id(1009), Review.post({ id: id(1009), booking: bookings.rows.get(id(9))!, by: CUSTOMER, rating: 5, comment: null, now }).snapshot());
    await expect(admin.get(id(1009))).rejects.toBeInstanceOf(NotFoundError);
    await expect(admin.get(id(1999))).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('S01 Reviews: decisions (RV-06)', () => {
  it('hides it with notes: off the rating, locked for the customer, in the admin log without the notes', async () => {
    const r = await flagged(1);
    const done = await admin.hide(SERNUS, r, { version: 2, customerNote: 'Phone numbers aren’t allowed', providerNote: 'Hidden for the phone number' });
    expect(done).toMatchObject({ version: 3, hidden: true, flag: { status: 'hidden', decidedAt: now.toISOString() } });
    expect(done.actions).toEqual([{ action: 'hidden', adminId: SERNUS, customerNote: 'Phone numbers aren’t allowed', providerNote: 'Hidden for the phone number', at: now.toISOString() }]);
    expect(reviews.audits).toEqual([{ adminId: SERNUS, action: 'review.hidden', targetType: 'review', targetId: r, details: { flagId: reviews.rows.get(r)!.flag!.id, reason: 'personal_details' }, at: now }]);
    expect(reviews.events.at(-1)).toMatchObject({ type: 'ReviewFlagDecided', payload: { action: 'hidden', reviewId: r } });
    expect(JSON.stringify(reviews.events.at(-1))).not.toContain('Phone numbers');

    const mine = (await team.mine(customer, id(1))).review!;
    expect(mine).toMatchObject({ hidden: true, sernus: { action: 'hidden', reason: 'personal_details', note: 'Phone numbers aren’t allowed', at: now.toISOString(), askedUntil: null } });
    await expect(team.edit(customer, id(1), { rating: 5, comment: null })).rejects.toMatchObject({ code: 'REVIEW_HIDDEN' });
    const forTeam = (await team.teamList(owner, { stars: 'all', limit: 20 })).items[0]!;
    expect(forTeam.flag).toEqual({ reason: 'personal_details', at: expect.any(String), status: 'hidden', askedUntil: null, sernusNote: 'Hidden for the phone number' });
    expect((await team.publicList(ORG, { stars: 'all', limit: 20 })).summary.count).toBe(0);

    // Shown again: it counts again; both sides are told.
    const back = await admin.unhide(SERNUS, r, { version: 3, ...notes });
    expect(back).toMatchObject({ hidden: false, flag: { status: 'kept' } });
    expect(reviews.audits.at(-1)).toMatchObject({ action: 'review.unhidden' });
    expect((await team.publicList(ORG, { stars: 'all', limit: 20 })).summary.count).toBe(1);
  });

  it('asks the customer: 7 days to edit past their usual day, the team sees it asked, then Sernus keeps it', async () => {
    const r = await flagged(1);
    now = new Date(completedAt.getTime() + 2 * DAY);
    const askedUntil = new Date(now.getTime() + 7 * DAY).toISOString();
    const asked = await admin.ask(SERNUS, r, { version: 2, customerNote: 'Please take out the phone number', providerNote: null });
    expect(asked.flag).toMatchObject({ status: 'asked', askedUntil, decidedAt: null });
    expect((await team.mine(customer, id(1))).review).toMatchObject({ editableUntil: askedUntil, sernus: { action: 'asked', note: 'Please take out the phone number', askedUntil } });
    expect((await team.teamList(owner, { stars: 'all', limit: 20 })).items[0]!.flag).toMatchObject({ status: 'asked', askedUntil });

    now = new Date(now.getTime() + DAY);
    await team.edit(customer, id(1), { rating: 2, comment: 'Slow' });
    const seen = await admin.get(r);
    expect(seen.flag).toMatchObject({ status: 'asked', editedSinceAsked: true });
    await expect(admin.ask(SERNUS, r, { version: seen.version, ...notes })).rejects.toMatchObject({ code: 'ALREADY_ASKED' });

    const kept = await admin.keep(SERNUS, r, { version: seen.version, ...notes });
    expect(kept.flag.status).toBe('kept');
    expect(kept.actions.map((a) => a.action)).toEqual(['asked', 'kept']);
    expect(reviews.audits.map((a) => a.action)).toEqual(['review.asked', 'review.kept']);
  });

  it('refuses a decision at an older version, and with nothing waiting', async () => {
    const r = await flagged(1);
    await expect(admin.hide(SERNUS, r, { version: 1, ...notes })).rejects.toBeInstanceOf(ConflictError);
    expect(reviews.audits).toEqual([]);
    await admin.keep(SERNUS, r, { version: 2, ...notes });
    await expect(admin.hide(SERNUS, r, { version: 3, ...notes })).rejects.toMatchObject({ code: 'NO_FLAG_WAITING' });
    await expect(admin.unhide(SERNUS, r, { version: 3, ...notes })).rejects.toMatchObject({ code: 'NOT_HIDDEN' });
    await expect(admin.keep(SERNUS, id(1999), { version: 1, ...notes })).rejects.toBeInstanceOf(NotFoundError);
  });
});
