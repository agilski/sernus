import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import { AdminProviderReview, ApiError, AuthSession, CustomerBooking, CustomerBookingDetail, ProviderBusiness } from '@sernus/contracts';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { CreateAdminUseCase } from '../src/modules/identity/application/create-admin.use-case.js';
import { USER_ACCOUNT_REPOSITORY, type UserAccountRepository } from '../src/modules/identity/application/ports/user-account.repository.js';
import { SessionIssuer } from '../src/modules/identity/application/session-issuer.js';
import { newId } from '../src/shared/domain/id.js';
import { addDays, localDate } from '../src/shared/domain/zoned-time.js';
import { OutboxHandlers } from '../src/shared/infrastructure/outbox/outbox-handlers.js';
import { PrismaService } from '../src/shared/infrastructure/prisma/prisma.service.js';
import { aUser } from './builders/user.builder.js';

// Requires Postgres (migrated) and Redis from `pnpm infra:up`. Real clock: bookings are a few days ahead.

const errorOf = (body: unknown) => ApiError.parse(body).error;
const ZONE = 'Asia/Jakarta';
const PIN = { lat: -6.241, lng: 106.992 };
const PASSWORD = 'a-long-admin-pass';
const REASON = 'Repeated no-shows reported by customers';

describe('Suspend and reinstate (e2e, roadmap 13.3)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const http = () => request(app.getHttpServer());
  const day = (n: number) => addDays(localDate(new Date(), ZONE), n);
  const at = (date: string, time: string) => new Date(`${date}T${time}:00+07:00`).toISOString();

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ThrottlerGuard)
      .useValue({ canActivate: () => true })
      .compile();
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

  const sernusAdmin = async () => {
    const email = `admin.${Date.now()}.${Math.floor(Math.random() * 1e6)}@sernus.id`;
    const { adminId } = await app.get(CreateAdminUseCase).execute({ email, name: 'Reviewer', password: PASSWORD });
    const session = AuthSession.parse((await http().post('/auth/admin/log-in').send({ email, password: PASSWORD }).expect(200)).body);
    return { adminId, auth: `Bearer ${session.accessToken}` };
  };

  const member = async (orgId: string, role: 'admin' | 'operator') => {
    const who = await account('staff');
    const id = newId();
    await prisma.providerMember.create({ data: { id, orgId, userId: who.userId, role, joinedAt: new Date() } });
    return { ...who, memberId: id };
  };

  const post = (path: string, auth: string, body: Record<string, unknown>) => http().post(path).set('authorization', auth).set('idempotency-key', newId()).send(body);
  const get = (path: string, auth: string) => http().get(path).set('authorization', auth);

  /** A live business open 08:00–17:00 every day, with an hourly service and a quote service; Owner, Admin and Operator. */
  const business = async () => {
    const owner = await account('staff');
    const { id: orgId } = ProviderBusiness.parse((await http().post('/provider/business').set('authorization', owner.auth).expect(201)).body);
    const now = new Date();
    const ac = await prisma.category.findFirstOrThrow({ where: { slug: 'ac' } });
    const bekasi = await prisma.area.findFirstOrThrow({ where: { slug: 'bekasi' } });
    await prisma.providerOrg.update({
      where: { id: orgId },
      data: { name: `Suspend ${orgId.slice(-6)}`, status: 'live', submittedAt: now, approvedAt: now, categoryId: ac.id, address: 'Jl. Ahmad Yani 1, Bekasi', lat: -6.24, lng: 106.99, areas: { create: [{ areaId: bekasi.id }] } },
    });
    await prisma.workingHours.deleteMany({ where: { orgId } });
    await prisma.workingHours.createMany({ data: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ orgId, weekday, opensMinute: 8 * 60, closesMinute: 17 * 60 })) });
    const serviceId = newId();
    const quoteId = newId();
    await prisma.serviceListing.createMany({
      data: [
        { id: serviceId, orgId, serviceType: 'standard', title: 'AC cleaning', price: 150_000, durationKind: 'hours', durationHours: 1, maxQuantity: 1, status: 'active', createdAt: now, updatedAt: now },
        { id: quoteId, orgId, serviceType: 'quote', title: 'New building AC setup', durationKind: 'full_day', minimumNoticeDays: 7, status: 'active', createdAt: now, updatedAt: now },
      ],
    });
    const { id: ownerMemberId } = await prisma.providerMember.findFirstOrThrow({ where: { orgId, role: 'owner' } });
    const admin = await member(orgId, 'admin');
    const operator = await member(orgId, 'operator');
    const book = async (time: string) => {
      const who = await account('customer');
      const booking = CustomerBooking.parse(
        (await post('/bookings', who.auth, { services: [{ serviceId }], start: at(day(3), time), address: { address: 'Jl. Melati 12, Bekasi', ...PIN } }).expect(201)).body,
      );
      return { ...booking, customer: who };
    };
    const requestQuote = async () => {
      const who = await account('customer');
      const booking = CustomerBooking.parse(
        (
          await post('/quote-requests', who.auth, {
            providerId: orgId,
            serviceId: quoteId,
            startDate: day(10),
            days: 1,
            address: { address: 'Jl. Melati 12, Bekasi', ...PIN },
            budget: { min: 5_000_000, max: 10_000_000 },
            notes: 'Three floors',
            answers: { units: 12 },
          }).expect(201)
        ).body,
      );
      return { ...booking, customer: who };
    };
    return { orgId, owner: { ...owner, memberId: ownerMemberId }, admin, operator, book, requestQuote };
  };

  const decide = (auth: string, orgId: string, what: 'suspend' | 'reinstate', body: object = {}) => http().post(`/admin/providers/${orgId}/${what}`).set('authorization', auth).send(body);
  const outboxOf = async (type: string, orgId: string) => {
    const rows = await prisma.outboxEvent.findMany({ where: { type, payload: { path: ['orgId'], equals: orgId } }, orderBy: { occurredAt: 'asc' } });
    return rows.map((row) => ({ eventId: row.id, type: row.type, payload: row.payload, occurredAt: row.occurredAt.toISOString() }));
  };

  it('SA-02/SA-02c/SA-03: suspending cancels Pending bookings and open quote requests, keeps confirmed work, hides the business and blocks new confirmations', async () => {
    const { orgId, owner, admin, operator, book, requestQuote } = await business();
    const sernus = await sernusAdmin();
    const pending = await book('10:00');
    const confirmed = await book('12:00');
    await post(`/provider/bookings/${confirmed.id}/confirm`, admin.auth, { version: 0, memberId: operator.memberId }).expect(200);
    const quote = await requestQuote();
    const late = await book('14:00');

    const suspended = AdminProviderReview.parse((await decide(sernus.auth, orgId, 'suspend', { reason: REASON }).expect(200)).body);
    expect(suspended.profile.status).toBe('suspended');
    expect(suspended.history.at(-1)).toMatchObject({ action: 'suspended', actorId: sernus.adminId, note: REASON });

    // Before the reaction runs, the business can't confirm what is still Pending.
    expect(errorOf((await post(`/provider/bookings/${late.id}/confirm`, admin.auth, { version: 0, memberId: operator.memberId }).expect(422)).body).code).toBe('PROVIDER_SUSPENDED');

    const [event] = await outboxOf('ProviderSuspended', orgId);
    expect(event?.payload).toEqual({ orgId, by: sernus.adminId });
    const handler = app.get(OutboxHandlers).get('ProviderSuspended', 'booking.cancel-on-suspension')!;
    await handler(event!);
    await handler(event!); // at least once: a second delivery changes nothing

    const statusOf = async (id: string) => (await prisma.booking.findUniqueOrThrow({ where: { id } })).status;
    expect(await statusOf(pending.id)).toBe('cancelled');
    expect(await statusOf(late.id)).toBe('cancelled');
    expect(await statusOf(quote.id)).toBe('cancelled');
    expect(await statusOf(confirmed.id)).toBe('booked');
    expect(await prisma.bookingStatusHistory.count({ where: { bookingId: pending.id, to: 'cancelled' } })).toBe(1);
    expect(await prisma.slotHold.count({ where: { bookingId: pending.id, releasedAt: null } })).toBe(0);
    const detail = CustomerBookingDetail.parse((await get(`/bookings/${pending.id}`, pending.customer.auth).expect(200)).body);
    expect(detail.cancellation).toMatchObject({ kind: 'provider_suspended', by: { kind: 'system' } });
    const [changed] = (await prisma.outboxEvent.findMany({ where: { type: 'BookingStatusChanged', payload: { path: ['bookingId'], equals: quote.id } }, orderBy: { occurredAt: 'desc' }, take: 1 }));
    expect(changed?.payload).toMatchObject({ to: 'cancelled', cancellation: 'provider_suspended' });

    // Hidden from customers.
    await http().get(`/providers/${orgId}`).expect(404);

    // The banner: Owner and Admins read the reason, an Operator only that it is suspended.
    for (const who of [owner, admin]) {
      expect(ProviderBusiness.parse((await get('/provider/business', who.auth).expect(200)).body).suspension).toMatchObject({ reason: REASON });
    }
    const asOperator = ProviderBusiness.parse((await get('/provider/business', operator.auth).expect(200)).body);
    expect(asOperator.status).toBe('suspended');
    expect(asOperator.suspension).toMatchObject({ reason: null });

    // The reason stays in the review history: the outbox and the admin log carry ids and codes only.
    const log = await prisma.adminAuditEntry.findMany({ where: { targetId: orgId }, orderBy: [{ at: 'asc' }, { id: 'asc' }] });
    expect(log.map((e) => [e.action, e.adminId])).toEqual([['provider.suspended', sernus.adminId]]);
    expect(JSON.stringify(log)).not.toContain(REASON);
    expect(JSON.stringify(await prisma.outboxEvent.findMany({ where: { payload: { path: ['orgId'], equals: orgId } } }))).not.toContain(REASON);
  });

  it('SA-04: reinstating brings the business back; it can confirm again and the banner clears', async () => {
    const { orgId, owner, admin, operator, book } = await business();
    const sernus = await sernusAdmin();
    await decide(sernus.auth, orgId, 'suspend', { reason: REASON }).expect(200);
    const reinstated = AdminProviderReview.parse((await decide(sernus.auth, orgId, 'reinstate').expect(200)).body);
    expect(reinstated.profile.status).toBe('live');
    expect(ProviderBusiness.parse((await get('/provider/business', owner.auth).expect(200)).body).suspension).toBeNull();
    await http().get(`/providers/${orgId}`).expect(200);

    // A late ProviderSuspended delivery after reinstating cancels nothing.
    const booking = await book('10:00');
    const [event] = await outboxOf('ProviderSuspended', orgId);
    await app.get(OutboxHandlers).get('ProviderSuspended', 'booking.cancel-on-suspension')!(event!);
    await post(`/provider/bookings/${booking.id}/confirm`, admin.auth, { version: 0, memberId: operator.memberId }).expect(200);

    expect((await outboxOf('ProviderReinstated', orgId)).map((e) => e.payload)).toEqual([{ orgId, by: sernus.adminId }]);
    const log = await prisma.adminAuditEntry.findMany({ where: { targetId: orgId }, orderBy: [{ at: 'asc' }, { id: 'asc' }] });
    expect(log.map((e) => e.action)).toEqual(['provider.suspended', 'provider.reinstated']);
  });

  it('SA-02a/SA-04: a reason is required; only a live business suspends and only a suspended one reinstates; staff are refused', async () => {
    const { orgId, owner } = await business();
    const sernus = await sernusAdmin();
    expect(errorOf((await decide(sernus.auth, orgId, 'suspend').expect(400)).body).code).toBe('VALIDATION_FAILED');
    expect(errorOf((await decide(sernus.auth, orgId, 'suspend', { reason: '   ' }).expect(400)).body).code).toBe('VALIDATION_FAILED');
    expect(errorOf((await decide(sernus.auth, orgId, 'suspend', { reason: 'x'.repeat(501) }).expect(400)).body).code).toBe('VALIDATION_FAILED');
    expect(errorOf((await decide(sernus.auth, orgId, 'reinstate').expect(422)).body).code).toBe('NOT_SUSPENDED');
    await decide(owner.auth, orgId, 'suspend', { reason: REASON }).expect(403);
    await decide(sernus.auth, orgId, 'suspend', { reason: REASON }).expect(200);
    expect(errorOf((await decide(sernus.auth, orgId, 'suspend', { reason: REASON }).expect(422)).body).code).toBe('NOT_LIVE');
    await decide(owner.auth, orgId, 'reinstate').expect(403);
    await http().post(`/admin/providers/${newId()}/suspend`).set('authorization', sernus.auth).send({ reason: REASON }).expect(404);
  });
});
