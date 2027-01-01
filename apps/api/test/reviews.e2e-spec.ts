import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import { ApiError, CustomerBookingPage, MyReview, MyReviewState, ProviderBusiness, ProviderReview, ProviderReviewPage, PublicProviderProfile, PublicReviewPage, ReviewHighlights } from '@sernus/contracts';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { USER_ACCOUNT_REPOSITORY, type UserAccountRepository } from '../src/modules/identity/application/ports/user-account.repository.js';
import { SessionIssuer } from '../src/modules/identity/application/session-issuer.js';
import { newId } from '../src/shared/domain/id.js';
import { OutboxHandlers } from '../src/shared/infrastructure/outbox/outbox-handlers.js';
import { PrismaService } from '../src/shared/infrastructure/prisma/prisma.service.js';
import { REVIEW_REPOSITORY, type ReviewRepository } from '../src/modules/reviews/application/ports/review.ports.js';
import { Review } from '../src/modules/reviews/domain/review.js';
import { aUser } from './builders/user.builder.js';

// Requires Postgres (migrated) and Redis from `pnpm infra:up`. Bookings are written straight to their
// end state (Completed with its history row, or Finished): reviews only reads them through booking.

const errorOf = (body: unknown) => ApiError.parse(body).error;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

describe('Reviews (e2e, roadmap 11.1, use cases §7)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(ThrottlerGuard).useValue({ canActivate: () => true }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await app.close();
  });

  const account = async (kind: 'staff' | 'customer') => {
    const digits = String(Math.floor(Math.random() * 1e9)).padStart(9, '0');
    const user = aUser().withId(newId()).withKind(kind).withPhone(`+62818${digits}`).verified().build();
    await app.get<UserAccountRepository>(USER_ACCOUNT_REPOSITORY).save(user);
    const { accessToken } = await app.get(SessionIssuer).start(user);
    return { userId: user.id, auth: `Bearer ${accessToken}` };
  };
  const member = async (orgId: string, role: 'admin' | 'operator') => {
    const who = await account('staff');
    await prisma.providerMember.create({ data: { id: newId(), orgId, userId: who.userId, role, joinedAt: new Date() } });
    return who;
  };
  const send = (method: 'post' | 'patch' | 'put' | 'delete', path: string, auth: string, body: Record<string, unknown> = {}) =>
    http()[method](path).set('authorization', auth).set('idempotency-key', newId()).send(body);
  const get = (path: string, auth?: string) => (auth ? http().get(path).set('authorization', auth) : http().get(path));

  /** A live business with its Owner, an Admin and an Operator. */
  const business = async () => {
    const owner = await account('staff');
    const { id: orgId } = ProviderBusiness.parse((await http().post('/provider/business').set('authorization', owner.auth).expect(201)).body);
    const now = new Date();
    const ac = await prisma.category.findFirstOrThrow({ where: { slug: 'ac' } });
    await prisma.providerOrg.update({ where: { id: orgId }, data: { name: `Reviewed ${orgId.slice(-6)}`, status: 'live', submittedAt: now, approvedAt: now, categoryId: ac.id, address: 'Jl. Ahmad Yani 1, Bekasi', lat: -6.24, lng: 106.99 } });
    return { orgId, owner, admin: await member(orgId, 'admin'), operator: await member(orgId, 'operator') };
  };

  /** A booking of `customerId` in its end state; Completed ones have their history row at `completedAt`. */
  const booking = async (orgId: string, customerId: string, status: 'completed' | 'finished', completedAt = new Date(Date.now() - HOUR)) => {
    const id = newId();
    const start = new Date(completedAt.getTime() - 3 * HOUR);
    await prisma.booking.create({
      data: {
        id,
        // A month no real booking uses, and a random 5-digit counter.
        referenceNo: `SRN-99${String(Math.floor(Math.random() * 100)).padStart(2, '0')}-${String(10_000 + Math.floor(Math.random() * 90_000))}`,
        type: 'standard',
        customerId,
        orgId,
        listingId: newId(),
        serviceTitle: 'AC cleaning',
        quantity: 1,
        unitPrice: 150_000,
        total: 150_000n,
        scheduledAt: start,
        endsAt: new Date(start.getTime() + HOUR),
        allDay: false,
        addressText: 'Jl. Melati 12, Bekasi',
        addressLat: -6.241,
        addressLng: 106.992,
        status,
        adminFee: 5_000,
        adminFeeWaived: true,
        submittedAt: new Date(start.getTime() - 2 * DAY),
        version: 6,
        updatedAt: completedAt,
      },
    });
    if (status === 'completed') await prisma.bookingStatusHistory.create({ data: { id: newId(), bookingId: id, from: 'finished', to: 'completed', actorKind: 'member', at: completedAt } });
    return id;
  };

  /** Hands the committed review events of this review to the notifications handler (what the worker does). */
  const notify = async (reviewId: string) => {
    const handlers = app.get(OutboxHandlers);
    const rows = await prisma.outboxEvent.findMany({ where: { payload: { path: ['reviewId'], equals: reviewId } }, orderBy: { id: 'asc' } });
    for (const row of rows) await handlers.get(row.type, 'notifications.notify')?.({ eventId: row.id, type: row.type, payload: row.payload, occurredAt: row.occurredAt.toISOString() });
    return rows.map((r) => r.type);
  };

  it('RV-01, RV-03: a paid booking is reviewed once; the card, the profile and See all reviews show it', async () => {
    const b = await business();
    const customer = await account('customer');
    const id = await booking(b.orgId, customer.userId, 'completed');

    const before = MyReviewState.parse((await get(`/bookings/${id}/review`, customer.auth).expect(200)).body);
    expect(before.review).toBeNull();
    expect(new Date(before.openUntil!).getTime()).toBeGreaterThan(Date.now() + 29 * DAY);
    const card = () => get('/bookings?tab=past', customer.auth).then((r) => CustomerBookingPage.parse(r.body).items.find((c) => c.id === id)!.review);
    expect(await card()).toEqual({ rating: null, openUntil: before.openUntil });

    const posted = MyReview.parse((await send('post', `/bookings/${id}/review`, customer.auth, { rating: 4, comment: '  Clean and on time ' }).expect(201)).body);
    expect(posted).toMatchObject({ bookingId: id, rating: 4, comment: 'Clean and on time', editedAt: null, reply: null, hidden: false });
    expect(await card()).toEqual({ rating: 4, openUntil: null });

    // RV-03: never a second one.
    expect(errorOf((await send('post', `/bookings/${id}/review`, customer.auth, { rating: 1 }).expect(422)).body).code).toBe('REVIEW_EXISTS');

    const page = PublicReviewPage.parse((await get(`/providers/${b.orgId}/reviews`).expect(200)).body);
    expect(page.summary).toEqual({ average: 4, count: 1, breakdown: { 5: 0, 4: 1, 3: 0, 2: 0, 1: 0 } });
    expect(page.items).toEqual([{ id: posted.id, rating: 4, comment: 'Clean and on time', authorName: 'Siti R.', serviceTitle: 'AC cleaning', postedAt: posted.postedAt, edited: false, reply: null }]);
    expect(PublicProviderProfile.parse((await get(`/providers/${b.orgId}`).expect(200)).body).rating).toEqual({ average: 4, count: 1 });

    // The Owner and Admins get a line (not a Needs action item).
    expect(await notify(posted.id)).toEqual(['ReviewPosted']);
    const lines = await prisma.notification.findMany({ where: { recipientKey: `m:${b.orgId}` } });
    expect(lines.map((l) => [l.type, l.linkType, l.linkId])).toEqual([['new_review', 'review', posted.id]]);
  });

  it('RV-02: not offered before payment, nor after 30 days; someone else’s booking is not found', async () => {
    const b = await business();
    const customer = await account('customer');
    const due = await booking(b.orgId, customer.userId, 'finished');
    expect(MyReviewState.parse((await get(`/bookings/${due}/review`, customer.auth).expect(200)).body)).toEqual({ openUntil: null, review: null });
    expect(errorOf((await send('post', `/bookings/${due}/review`, customer.auth, { rating: 5 }).expect(422)).body).code).toBe('REVIEW_NOT_OPEN');

    const old = await booking(b.orgId, customer.userId, 'completed', new Date(Date.now() - 31 * DAY));
    expect(errorOf((await send('post', `/bookings/${old}/review`, customer.auth, { rating: 5 }).expect(422)).body).code).toBe('REVIEW_WINDOW_CLOSED');

    const stranger = await account('customer');
    await get(`/bookings/${due}/review`, stranger.auth).expect(404);
    await send('post', `/bookings/${due}/review`, stranger.auth, { rating: 5 }).expect(404);
    await get(`/bookings/${due}/review`, b.owner.auth).expect(403);
    expect(errorOf((await send('post', `/bookings/${due}/review`, customer.auth, { rating: 6 }).expect(400)).body).code).toBe('VALIDATION_FAILED');
  });

  it('two posts at once: one review', async () => {
    const b = await business();
    const customer = await account('customer');
    const id = await booking(b.orgId, customer.userId, 'completed');
    const results = await Promise.all([send('post', `/bookings/${id}/review`, customer.auth, { rating: 5 }), send('post', `/bookings/${id}/review`, customer.auth, { rating: 3 })]);
    expect(results.map((r) => r.status).sort((a, b) => a - b)).toEqual([201, 422]);
    expect(await prisma.review.count({ where: { bookingId: id } })).toBe(1);
  });

  it('the customer edits or deletes within 1 day; a deleted review can be written again', async () => {
    const b = await business();
    const customer = await account('customer');
    const id = await booking(b.orgId, customer.userId, 'completed');
    await send('post', `/bookings/${id}/review`, customer.auth, { rating: 2, comment: 'Late' }).expect(201);
    const edited = MyReview.parse((await send('patch', `/bookings/${id}/review`, customer.auth, { rating: 3, comment: 'Late but fine' }).expect(200)).body);
    expect(edited).toMatchObject({ rating: 3, comment: 'Late but fine', editedAt: expect.any(String) });
    expect(PublicReviewPage.parse((await get(`/providers/${b.orgId}/reviews`).expect(200)).body).items[0]!.edited).toBe(true);

    await send('delete', `/bookings/${id}/review`, customer.auth).expect(204);
    expect(MyReviewState.parse((await get(`/bookings/${id}/review`, customer.auth).expect(200)).body)).toMatchObject({ review: null, openUntil: expect.any(String) });
    const again = MyReview.parse((await send('post', `/bookings/${id}/review`, customer.auth, { rating: 5 }).expect(201)).body);

    // Past a day it is locked.
    await prisma.review.update({ where: { id: again.id }, data: { postedAt: new Date(Date.now() - DAY - 60_000) } });
    expect(errorOf((await send('patch', `/bookings/${id}/review`, customer.auth, { rating: 1 }).expect(422)).body).code).toBe('REVIEW_LOCKED');
    expect(errorOf((await send('delete', `/bookings/${id}/review`, customer.auth).expect(422)).body).code).toBe('REVIEW_LOCKED');
  });

  it('RV-04: one public reply by the Owner or an Admin; the customer is told, and the provider when a replied review changes', async () => {
    const b = await business();
    const customer = await account('customer');
    const id = await booking(b.orgId, customer.userId, 'completed');
    const posted = MyReview.parse((await send('post', `/bookings/${id}/review`, customer.auth, { rating: 2, comment: 'Messy' }).expect(201)).body);

    expect(errorOf((await send('post', `/provider/reviews/${posted.id}/reply`, b.operator.auth, { text: 'Sorry' }).expect(403)).body).code).toBe('FORBIDDEN');
    const replied = ProviderReview.parse((await send('post', `/provider/reviews/${posted.id}/reply`, b.admin.auth, { text: 'Sorry, we will do better' }).expect(200)).body);
    expect(replied).toMatchObject({ reply: { text: 'Sorry, we will do better', editedAt: null }, canReply: false, canFlag: true });
    expect(errorOf((await send('post', `/provider/reviews/${posted.id}/reply`, b.owner.auth, { text: 'Again' }).expect(422)).body).code).toBe('REPLY_EXISTS');
    expect(ProviderReview.parse((await send('put', `/provider/reviews/${posted.id}/reply`, b.owner.auth, { text: 'Sorry about that' }).expect(200)).body).reply?.editedAt).not.toBeNull();

    expect(PublicReviewPage.parse((await get(`/providers/${b.orgId}/reviews`).expect(200)).body).items[0]!.reply?.text).toBe('Sorry about that');
    expect(MyReviewState.parse((await get(`/bookings/${id}/review`, customer.auth).expect(200)).body).review!.reply?.text).toBe('Sorry about that');

    await send('patch', `/bookings/${id}/review`, customer.auth, { rating: 4, comment: 'They fixed it' }).expect(200);
    expect(await notify(posted.id)).toEqual(['ReviewPosted', 'ReviewReplied', 'ReviewEdited']);
    const lines = await prisma.notification.findMany({ where: { OR: [{ recipientKey: `m:${b.orgId}` }, { recipientKey: `u:${customer.userId}` }] }, orderBy: { id: 'asc' } });
    expect(lines.map((l) => [l.recipientKey.slice(0, 1), l.type])).toEqual([
      ['m', 'new_review'],
      ['u', 'review_replied'],
      ['m', 'review_edited'],
    ]);

    // Deleting the reply lets a new one be written; another business never sees it.
    expect(ProviderReview.parse((await send('delete', `/provider/reviews/${posted.id}/reply`, b.owner.auth).expect(200)).body)).toMatchObject({ reply: null, canReply: true });
    await send('post', `/provider/reviews/${posted.id}/reply`, b.owner.auth, { text: 'Thank you!' }).expect(200);
    const other = await business();
    await send('post', `/provider/reviews/${posted.id}/flag`, other.owner.auth, { reason: 'other' }).expect(404);
  });

  it('RV-05: a flagged review stays visible, waiting for Sernus; the team list shows the flag', async () => {
    const b = await business();
    const customer = await account('customer');
    const id = await booking(b.orgId, customer.userId, 'completed');
    const posted = MyReview.parse((await send('post', `/bookings/${id}/review`, customer.auth, { rating: 1, comment: 'Call me at 0812…' }).expect(201)).body);

    await send('post', `/provider/reviews/${posted.id}/flag`, b.operator.auth, { reason: 'personal_details' }).expect(403);
    const flagged = ProviderReview.parse((await send('post', `/provider/reviews/${posted.id}/flag`, b.owner.auth, { reason: 'personal_details', note: 'Phone number' }).expect(200)).body);
    expect(flagged).toMatchObject({ flag: { reason: 'personal_details', status: 'waiting' }, canFlag: false, hidden: false });
    expect(errorOf((await send('post', `/provider/reviews/${posted.id}/flag`, b.admin.auth, { reason: 'other' }).expect(422)).body).code).toBe('FLAG_WAITING');

    expect(PublicReviewPage.parse((await get(`/providers/${b.orgId}/reviews`).expect(200)).body).items.map((r) => r.id)).toEqual([posted.id]);
    expect(MyReviewState.parse((await get(`/bookings/${id}/review`, customer.auth).expect(200)).body).review).not.toHaveProperty('flag');
    const team = ProviderReviewPage.parse((await get('/provider/reviews', b.operator.auth).expect(200)).body);
    expect(team.items.map((r) => [r.id, r.flag?.status, r.canReply, r.canFlag])).toEqual([[posted.id, 'waiting', false, false]]);
    expect(await prisma.reviewFlag.count({ where: { reviewId: posted.id } })).toBe(1);
    const events = await prisma.outboxEvent.findMany({ where: { type: 'ReviewFlagged', payload: { path: ['reviewId'], equals: posted.id } } });
    expect(events).toHaveLength(1);
    expect(JSON.stringify(events[0]!.payload)).not.toContain('Phone');
  });

  it('the repository: one review per booking, and a stale copy never overwrites or deletes', async () => {
    const b = await business();
    const customer = await account('customer');
    const id = await booking(b.orgId, customer.userId, 'completed');
    const repo = app.get<ReviewRepository>(REVIEW_REPOSITORY);
    const reviewable = { id, orgId: b.orgId, customerId: customer.userId, status: 'completed' as const, serviceTitle: 'AC cleaning', completedAt: new Date(Date.now() - HOUR) };
    const write = (rating: number) => Review.post({ id: newId(), booking: reviewable, by: customer.userId, rating, comment: null, now: new Date() });
    expect(await repo.create(write(5))).toBe(true);
    // The race the use case's check can't see: the unique booking index answers.
    expect(await repo.create(write(3))).toBe(false);

    const first = (await repo.ofBooking(id))!;
    const stale = (await repo.ofBooking(id))!;
    first.edit({ by: customer.userId, rating: 4, comment: 'Changed', now: new Date() });
    expect(await repo.save(first)).toBe(true);
    stale.edit({ by: customer.userId, rating: 1, comment: null, now: new Date() });
    expect(await repo.save(stale)).toBe(false);
    const staleDelete = Review.restore(stale.snapshot());
    staleDelete.delete({ by: customer.userId, now: new Date() });
    expect(await repo.remove(staleDelete)).toBe(false);
    expect((await repo.ofBooking(id))!.snapshot()).toMatchObject({ rating: 4, comment: 'Changed', version: 2 });
  });

  it('See all reviews: star filters, pages and hidden reviews left out; a business that isn’t live is not found', async () => {
    const b = await business();
    for (const rating of [5, 4, 3, 1]) {
      const customer = await account('customer');
      await send('post', `/bookings/${await booking(b.orgId, customer.userId, 'completed')}/review`, customer.auth, { rating }).expect(201);
    }
    const one = await prisma.review.findFirstOrThrow({ where: { orgId: b.orgId, rating: 1 } });
    await prisma.review.update({ where: { id: one.id }, data: { hiddenAt: new Date() } });

    const all = PublicReviewPage.parse((await get(`/providers/${b.orgId}/reviews`).expect(200)).body);
    expect(all.summary).toEqual({ average: 4, count: 3, breakdown: { 5: 1, 4: 1, 3: 1, 2: 0, 1: 0 } });
    expect(all.items.map((r) => r.rating)).toEqual([3, 4, 5]);
    expect(PublicReviewPage.parse((await get(`/providers/${b.orgId}/reviews?stars=3_and_below`).expect(200)).body).items.map((r) => r.rating)).toEqual([3]);
    const first = PublicReviewPage.parse((await get(`/providers/${b.orgId}/reviews?limit=2`).expect(200)).body);
    const second = PublicReviewPage.parse((await get(`/providers/${b.orgId}/reviews?limit=2&cursor=${first.nextCursor}`).expect(200)).body);
    expect([...first.items, ...second.items].map((r) => r.rating)).toEqual([3, 4, 5]);
    expect(second.nextCursor).toBeNull();
    // The team still sees the hidden one.
    expect(ProviderReviewPage.parse((await get('/provider/reviews', b.owner.auth).expect(200)).body).items.map((r) => [r.rating, r.hidden])).toContainEqual([1, true]);

    await prisma.providerOrg.update({ where: { id: b.orgId }, data: { status: 'suspended', suspendedReason: 'Test suspension', suspendedAt: new Date() } });
    await get(`/providers/${b.orgId}/reviews`).expect(404);
  });

  it('What customers say on Home: the newest 4–5 star review with a comment of three live businesses; hidden and flagged ones left out', async () => {
    const post = async (orgId: string, rating: number, comment: string | null) => {
      const customer = await account('customer');
      return MyReview.parse((await send('post', `/bookings/${await booking(orgId, customer.userId, 'completed')}/review`, customer.auth, { rating, comment }).expect(201)).body).id;
    };
    const [a, b, c] = [await business(), await business(), await business()];
    await post(a.orgId, 5, 'Older one');
    const ofA = await post(a.orgId, 4, 'Tidy and on time');
    const ofB = await post(b.orgId, 5, 'Quick replies');
    await post(c.orgId, 2, 'Late');
    await post(c.orgId, 5, null);
    const ofC = await post(c.orgId, 5, 'Explained everything');

    const shown = ReviewHighlights.parse((await get('/reviews/highlights').expect(200)).body);
    expect(shown.items.map((r) => [r.id, r.rating, r.comment])).toEqual([
      [ofC, 5, 'Explained everything'],
      [ofB, 5, 'Quick replies'],
      [ofA, 4, 'Tidy and on time'],
    ]);

    await prisma.review.update({ where: { id: ofC }, data: { hiddenAt: new Date() } });
    await send('post', `/provider/reviews/${ofB}/flag`, b.owner.auth, { reason: 'other' }).expect(200);
    const after = ReviewHighlights.parse((await get('/reviews/highlights').expect(200)).body);
    expect(after.items.map((r) => r.id)).not.toContain(ofC);
    expect(after.items.map((r) => r.id)).not.toContain(ofB);
  });
});
