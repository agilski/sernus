import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import { AdminFlaggedReview, ApiError, AuthSession, MyReview, MyReviewState, ProviderBusiness, ProviderReviewPage, PublicReviewPage } from '@sernus/contracts';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { CreateAdminUseCase } from '../src/modules/identity/application/create-admin.use-case.js';
import { USER_ACCOUNT_REPOSITORY, type UserAccountRepository } from '../src/modules/identity/application/ports/user-account.repository.js';
import { SessionIssuer } from '../src/modules/identity/application/session-issuer.js';
import { newId } from '../src/shared/domain/id.js';
import { OutboxHandlers } from '../src/shared/infrastructure/outbox/outbox-handlers.js';
import { PrismaService } from '../src/shared/infrastructure/prisma/prisma.service.js';
import { aUser } from './builders/user.builder.js';

// Requires Postgres (migrated) and Redis from `pnpm infra:up`.

const errorOf = (body: unknown) => ApiError.parse(body).error;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const PASSWORD = 'a-long-admin-pass';
const CUSTOMER_NOTE = 'Please take out the phone number';
const PROVIDER_NOTE = 'We asked the customer to edit it';

describe('Review flag decisions (e2e, roadmap 13.3, RV-06)', () => {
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
    const user = aUser().withId(newId()).withKind(kind).withPhone(`+62819${digits}`).verified().build();
    await app.get<UserAccountRepository>(USER_ACCOUNT_REPOSITORY).save(user);
    const { accessToken } = await app.get(SessionIssuer).start(user);
    return { userId: user.id, auth: `Bearer ${accessToken}` };
  };
  const sernusAdmin = async () => {
    const email = `admin.${Date.now()}.${Math.floor(Math.random() * 1e6)}@sernus.id`;
    const { adminId } = await app.get(CreateAdminUseCase).execute({ email, name: 'Reviewer', password: PASSWORD });
    const session = AuthSession.parse((await http().post('/auth/admin/log-in').send({ email, password: PASSWORD }).expect(200)).body);
    return { adminId, auth: `Bearer ${session.accessToken}` };
  };
  const send = (method: 'post' | 'patch', path: string, auth: string, body: Record<string, unknown> = {}) => http()[method](path).set('authorization', auth).set('idempotency-key', newId()).send(body);
  const get = (path: string, auth?: string) => (auth ? http().get(path).set('authorization', auth) : http().get(path));

  /** A live business, a customer's Completed booking and their 1-star review, flagged by the Owner. */
  const flaggedReview = async () => {
    const owner = await account('staff');
    const { id: orgId } = ProviderBusiness.parse((await http().post('/provider/business').set('authorization', owner.auth).expect(201)).body);
    const now = new Date();
    const ac = await prisma.category.findFirstOrThrow({ where: { slug: 'ac' } });
    await prisma.providerOrg.update({ where: { id: orgId }, data: { name: `Flagged ${orgId.slice(-6)}`, status: 'live', submittedAt: now, approvedAt: now, categoryId: ac.id, address: 'Jl. Ahmad Yani 1, Bekasi', lat: -6.24, lng: 106.99 } });
    const customer = await account('customer');
    const bookingId = newId();
    const completedAt = new Date(Date.now() - HOUR);
    const start = new Date(completedAt.getTime() - 3 * HOUR);
    await prisma.booking.create({
      data: {
        id: bookingId,
        referenceNo: `SRN-98${String(Math.floor(Math.random() * 100)).padStart(2, '0')}-${String(10_000 + Math.floor(Math.random() * 90_000))}`,
        type: 'standard',
        customerId: customer.userId,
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
        status: 'completed',
        adminFee: 5_000,
        adminFeeWaived: true,
        submittedAt: new Date(start.getTime() - 2 * DAY),
        version: 6,
        updatedAt: completedAt,
      },
    });
    await prisma.bookingStatusHistory.create({ data: { id: newId(), bookingId, from: 'finished', to: 'completed', actorKind: 'member', at: completedAt } });
    const review = MyReview.parse((await send('post', `/bookings/${bookingId}/review`, customer.auth, { rating: 1, comment: 'Call me on 0812 0000 0000' }).expect(201)).body);
    await send('post', `/provider/reviews/${review.id}/flag`, owner.auth, { reason: 'personal_details', note: 'Shares a phone number' }).expect(200);
    return { orgId, owner, customer, bookingId, reviewId: review.id };
  };

  const decide = (auth: string, reviewId: string, what: 'hide' | 'keep' | 'ask' | 'unhide', body: Record<string, unknown>) => send('post', `/admin/reviews/${reviewId}/${what}`, auth, body);
  /** Hands this review's committed events to the notifications handler (what the worker does). */
  const notify = async (reviewId: string) => {
    const handlers = app.get(OutboxHandlers);
    const rows = await prisma.outboxEvent.findMany({ where: { type: 'ReviewFlagDecided', payload: { path: ['reviewId'], equals: reviewId } }, orderBy: { id: 'asc' } });
    for (const row of rows) await handlers.get(row.type, 'notifications.notify')!({ eventId: row.id, type: row.type, payload: row.payload, occurredAt: row.occurredAt.toISOString() });
  };

  it('asks the customer (7 days past their day to edit), then hides it; both sides told; shown again', async () => {
    const s = await flaggedReview();
    const sernus = await sernusAdmin();
    const queued = AdminFlaggedReview.array().parse((await get('/admin/reviews', sernus.auth).expect(200)).body).find((r) => r.reviewId === s.reviewId)!;
    expect(queued).toMatchObject({ orgId: s.orgId, customerId: s.customer.userId, rating: 1, flag: { reason: 'personal_details', note: 'Shares a phone number', status: 'waiting' } });

    // Two days on, the customer's own day to edit is over.
    await prisma.review.update({ where: { id: s.reviewId }, data: { postedAt: new Date(Date.now() - 2 * DAY) } });
    expect(errorOf((await send('patch', `/bookings/${s.bookingId}/review`, s.customer.auth, { rating: 2, comment: 'Slow' }).expect(422)).body).code).toBe('REVIEW_LOCKED');

    const asked = AdminFlaggedReview.parse((await decide(sernus.auth, s.reviewId, 'ask', { version: queued.version, customerNote: CUSTOMER_NOTE, providerNote: PROVIDER_NOTE }).expect(200)).body);
    expect(asked.flag.status).toBe('asked');
    expect(new Date(asked.flag.askedUntil!).getTime()).toBeGreaterThan(Date.now() + 7 * DAY - 60_000);
    const mine = MyReviewState.parse((await get(`/bookings/${s.bookingId}/review`, s.customer.auth).expect(200)).body).review!;
    expect(mine).toMatchObject({ editableUntil: asked.flag.askedUntil, sernus: { action: 'asked', reason: 'personal_details', note: CUSTOMER_NOTE } });
    const edited = MyReview.parse((await send('patch', `/bookings/${s.bookingId}/review`, s.customer.auth, { rating: 2, comment: 'Slow, no phone this time' }).expect(200)).body);
    expect(edited.comment).toBe('Slow, no phone this time');

    const seen = AdminFlaggedReview.parse((await get(`/admin/reviews/${s.reviewId}`, sernus.auth).expect(200)).body);
    expect(seen.flag).toMatchObject({ status: 'asked', editedSinceAsked: true });
    // An older version is refused; nothing is logged.
    await decide(sernus.auth, s.reviewId, 'hide', { version: asked.version }).expect(409);

    const hidden = AdminFlaggedReview.parse((await decide(sernus.auth, s.reviewId, 'hide', { version: seen.version, customerNote: 'Hidden for the phone number' }).expect(200)).body);
    expect(hidden).toMatchObject({ hidden: true, flag: { status: 'hidden' } });
    expect(hidden.actions.map((a) => [a.action, a.adminId])).toEqual([
      ['asked', sernus.adminId],
      ['hidden', sernus.adminId],
    ]);
    expect(errorOf((await send('patch', `/bookings/${s.bookingId}/review`, s.customer.auth, { rating: 5 }).expect(422)).body).code).toBe('REVIEW_HIDDEN');
    expect(PublicReviewPage.parse((await get(`/providers/${s.orgId}/reviews`).expect(200)).body).summary.count).toBe(0);
    const team = ProviderReviewPage.parse((await get('/provider/reviews', s.owner.auth).expect(200)).body).items[0]!;
    expect(team).toMatchObject({ hidden: true, flag: { status: 'hidden', sernusNote: null } });

    // Both sides are told each time; the notes stay on the review, never in a line or an event.
    await notify(s.reviewId);
    const lines = await prisma.notification.findMany({ where: { OR: [{ recipientKey: `u:${s.customer.userId}` }, { recipientKey: `m:${s.orgId}` }], type: { startsWith: 'review_' } }, orderBy: { createdAt: 'asc' } });
    expect(lines.map((l) => [l.recipientKey.slice(0, 2), l.type])).toEqual(
      expect.arrayContaining([
        ['u:', 'review_asked'],
        ['m:', 'review_flag_asked'],
        ['u:', 'review_hidden'],
        ['m:', 'review_flag_hidden'],
      ]),
    );
    const events = await prisma.outboxEvent.findMany({ where: { payload: { path: ['reviewId'], equals: s.reviewId } } });
    for (const text of [CUSTOMER_NOTE, PROVIDER_NOTE, 'Hidden for the phone number']) {
      expect(JSON.stringify(lines)).not.toContain(text);
      expect(JSON.stringify(events)).not.toContain(text);
    }

    const back = AdminFlaggedReview.parse((await decide(sernus.auth, s.reviewId, 'unhide', { version: hidden.version }).expect(200)).body);
    expect(back).toMatchObject({ hidden: false, flag: { status: 'kept' } });
    expect(PublicReviewPage.parse((await get(`/providers/${s.orgId}/reviews`).expect(200)).body).summary.count).toBe(1);

    const log = await prisma.adminAuditEntry.findMany({ where: { targetId: s.reviewId }, orderBy: [{ at: 'asc' }, { id: 'asc' }] });
    expect(log.map((e) => [e.action, e.adminId, e.targetType])).toEqual([
      ['review.asked', sernus.adminId, 'review'],
      ['review.hidden', sernus.adminId, 'review'],
      ['review.unhidden', sernus.adminId, 'review'],
    ]);
    expect(JSON.stringify(log)).not.toContain(CUSTOMER_NOTE);
  });

  it('keeps it; nothing left to decide; only Sernus admins decide', async () => {
    const s = await flaggedReview();
    const sernus = await sernusAdmin();
    await get('/admin/reviews', s.owner.auth).expect(403);
    await decide(s.owner.auth, s.reviewId, 'keep', { version: 2 }).expect(403);
    expect(errorOf((await decide(sernus.auth, s.reviewId, 'keep', {}).expect(400)).body).code).toBe('VALIDATION_FAILED');
    expect(errorOf((await decide(sernus.auth, s.reviewId, 'keep', { version: 2, customerNote: 'x'.repeat(501) }).expect(400)).body).code).toBe('VALIDATION_FAILED');

    const kept = AdminFlaggedReview.parse((await decide(sernus.auth, s.reviewId, 'keep', { version: 2 }).expect(200)).body);
    expect(kept.flag.status).toBe('kept');
    expect(AdminFlaggedReview.array().parse((await get('/admin/reviews?status=decided', sernus.auth).expect(200)).body).map((r) => r.reviewId)).toContain(s.reviewId);
    expect(AdminFlaggedReview.array().parse((await get('/admin/reviews', sernus.auth).expect(200)).body).map((r) => r.reviewId)).not.toContain(s.reviewId);
    expect(errorOf((await decide(sernus.auth, s.reviewId, 'hide', { version: kept.version }).expect(422)).body).code).toBe('NO_FLAG_WAITING');
    expect(errorOf((await decide(sernus.auth, s.reviewId, 'unhide', { version: kept.version }).expect(422)).body).code).toBe('NOT_HIDDEN');
    await get(`/admin/reviews/${newId()}`, sernus.auth).expect(404);
  });
});
