import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import { AdminAccountView, ApiError, AuthSession, ChatThread, CustomerBooking, CustomerBookingDetail, Profile, ProviderBusiness } from '@sernus/contracts';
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
const ADDRESS = { address: 'Jl. Melati 12, Bekasi', ...PIN };
const PASSWORD = 'a-long-admin-pass';
const NOTE = 'Shouted at two technicians';

describe('Customer warnings and bans (e2e, roadmap 13.3)', () => {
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
    const user = aUser().withId(newId()).withKind(kind).withPhone(`+62817${digits}`).verified().build();
    await app.get<UserAccountRepository>(USER_ACCOUNT_REPOSITORY).save(user);
    const { accessToken } = await app.get(SessionIssuer).start(user);
    return { userId: user.id, auth: `Bearer ${accessToken}` };
  };

  const sernusAdmin = async () => {
    const email = `admin.${Date.now()}.${Math.floor(Math.random() * 1e6)}@sernus.id`;
    const { adminId } = await app.get(CreateAdminUseCase).execute({ email, name: 'Support', password: PASSWORD });
    const session = AuthSession.parse((await http().post('/auth/admin/log-in').send({ email, password: PASSWORD }).expect(200)).body);
    return { adminId, auth: `Bearer ${session.accessToken}` };
  };

  const post = (path: string, auth: string, body: Record<string, unknown>) => http().post(path).set('authorization', auth).set('idempotency-key', newId()).send(body);
  const get = (path: string, auth: string) => http().get(path).set('authorization', auth);

  /** A live business open 08:00–17:00 every day, with an hourly service and a quote service; an Admin and an Operator. */
  const business = async () => {
    const owner = await account('staff');
    const { id: orgId } = ProviderBusiness.parse((await http().post('/provider/business').set('authorization', owner.auth).expect(201)).body);
    const now = new Date();
    const ac = await prisma.category.findFirstOrThrow({ where: { slug: 'ac' } });
    const bekasi = await prisma.area.findFirstOrThrow({ where: { slug: 'bekasi' } });
    await prisma.providerOrg.update({
      where: { id: orgId },
      data: { name: `Ban ${orgId.slice(-6)}`, status: 'live', submittedAt: now, approvedAt: now, categoryId: ac.id, address: 'Jl. Ahmad Yani 1, Bekasi', lat: -6.24, lng: 106.99, areas: { create: [{ areaId: bekasi.id }] } },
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
    const staff = async (role: 'admin' | 'operator') => {
      const who = await account('staff');
      const id = newId();
      await prisma.providerMember.create({ data: { id, orgId, userId: who.userId, role, joinedAt: now } });
      return { ...who, memberId: id };
    };
    const admin = await staff('admin');
    const operator = await staff('operator');
    const book = (auth: string, time: string) => post('/bookings', auth, { services: [{ serviceId }], start: at(day(3), time), address: ADDRESS });
    const requestQuote = (auth: string) =>
      post('/quote-requests', auth, { providerId: orgId, serviceId: quoteId, startDate: day(10), days: 1, address: ADDRESS, budget: { min: 5_000_000, max: 10_000_000 }, notes: 'Three floors', answers: { units: 12 } });
    return { orgId, admin, operator, book, requestQuote };
  };

  const runHandler = async (userId: string, type: string, name: string) => {
    const handler = app.get(OutboxHandlers).get(type, name)!;
    const rows = await prisma.outboxEvent.findMany({ where: { type, payload: { path: ['userId'], equals: userId } }, orderBy: { id: 'asc' } });
    for (const row of rows) await handler({ eventId: row.id, type: row.type, payload: row.payload as Record<string, unknown>, occurredAt: row.occurredAt.toISOString() });
    return rows;
  };

  it('a warning shows on the profile; a ban cancels what is Pending, keeps booked work, and makes the account read only until lifted', async () => {
    const sernus = await sernusAdmin();
    const [a, b, c] = [await business(), await business(), await business()];
    const siti = await account('customer');

    const pending = CustomerBooking.parse((await a.book(siti.auth, '10:00').expect(201)).body);
    const confirmed = CustomerBooking.parse((await b.book(siti.auth, '12:00').expect(201)).body);
    await post(`/provider/bookings/${confirmed.id}/confirm`, b.admin.auth, { version: 0, memberId: b.operator.memberId }).expect(200);
    const quote = CustomerBooking.parse((await c.requestQuote(siti.auth).expect(201)).body);
    const chat = ChatThread.parse((await post('/chats', siti.auth, { orgId: b.orgId }).expect(200)).body);

    // Only Sernus admins.
    await post(`/admin/accounts/${siti.userId}/ban`, a.admin.auth, { reason: 'abusive_behaviour' }).expect(403);
    await post(`/admin/accounts/${siti.userId}/warn`, siti.auth, { reason: 'no_shows' }).expect(403);

    // Only customers.
    expect(errorOf((await post(`/admin/accounts/${a.operator.userId}/ban`, sernus.auth, { reason: 'other' }).expect(422)).body).code).toBe('NOT_A_CUSTOMER');

    const warned = AdminAccountView.parse((await post(`/admin/accounts/${siti.userId}/warn`, sernus.auth, { reason: 'no_shows', note: '  ' }).expect(200)).body);
    expect(warned.warnings).toEqual([expect.objectContaining({ reason: 'no_shows', note: null })]);
    expect(warned.ban).toBeNull();

    const banned = AdminAccountView.parse((await post(`/admin/accounts/${siti.userId}/ban`, sernus.auth, { reason: 'abusive_behaviour', note: NOTE }).expect(200)).body);
    expect(banned.ban).toMatchObject({ reason: 'abusive_behaviour', note: NOTE });
    expect(errorOf((await post(`/admin/accounts/${siti.userId}/ban`, sernus.auth, { reason: 'other' }).expect(422)).body).code).toBe('ALREADY_BANNED');

    // Still logs in: the profile shows the ban and the warning.
    const profile = Profile.parse((await get('/user', siti.auth).expect(200)).body);
    expect(profile.ban).toMatchObject({ reason: 'abusive_behaviour', note: NOTE });
    expect(profile.warnings.map((w) => w.reason)).toEqual(['no_shows']);

    // Deleting it themselves would free the phone to sign up again: only Sernus support can (security review).
    expect(errorOf((await post('/user/delete', siti.auth, { password: 'whatever-it-is' }).expect(422)).body)).toMatchObject({ code: 'ACCOUNT_DELETION_BLOCKED', details: { reason: 'banned' } });

    // Nor change the phone: the old number would be free to sign up again.
    expect(errorOf((await post('/user/phone', siti.auth, { phone: '+6281299990000', password: 'whatever-it-is' }).expect(403)).body).code).toBe('CUSTOMER_BANNED');

    // Before the reaction runs, the business can't confirm what is still Pending.
    expect(errorOf((await post(`/provider/bookings/${pending.id}/confirm`, a.admin.auth, { version: 0, memberId: a.operator.memberId }).expect(403)).body).code).toBe('CUSTOMER_BANNED');

    // The reaction: twice, since delivery is at least once.
    const [event] = await runHandler(siti.userId, 'CustomerBanned', 'booking.cancel-on-ban');
    expect(event?.payload).toEqual({ userId: siti.userId, reason: 'abusive_behaviour', hasNote: true });
    await runHandler(siti.userId, 'CustomerBanned', 'booking.cancel-on-ban');

    const statusOf = async (id: string) => (await prisma.booking.findUniqueOrThrow({ where: { id } })).status;
    expect(await statusOf(pending.id)).toBe('cancelled');
    expect(await statusOf(quote.id)).toBe('cancelled');
    expect(await statusOf(confirmed.id)).toBe('booked');
    expect(await prisma.bookingStatusHistory.findMany({ where: { bookingId: pending.id, to: 'cancelled' }, select: { reasonCode: true } })).toEqual([{ reasonCode: 'customer_banned' }]);
    expect(await prisma.slotHold.count({ where: { bookingId: pending.id, releasedAt: null } })).toBe(0);
    const detail = CustomerBookingDetail.parse((await get(`/bookings/${pending.id}`, siti.auth).expect(200)).body);
    expect(detail.cancellation).toMatchObject({ kind: 'customer_banned', by: { kind: 'system' } });

    // Read only: no booking, quote request or message; the business can still write.
    expect(errorOf((await a.book(siti.auth, '14:00').expect(403)).body).code).toBe('CUSTOMER_BANNED');
    expect(errorOf((await a.requestQuote(siti.auth).expect(403)).body).code).toBe('CUSTOMER_BANNED');
    expect(errorOf((await post('/chats', siti.auth, { orgId: a.orgId }).expect(403)).body).code).toBe('CUSTOMER_BANNED');
    expect(errorOf((await post(`/chats/${chat.id}/messages`, siti.auth, { kind: 'text', body: 'halo' }).expect(403)).body).code).toBe('CUSTOMER_BANNED');
    expect(ChatThread.parse((await get(`/chats/${chat.id}`, siti.auth).expect(200)).body).canSend).toBe(false);
    await post(`/provider/chats/${chat.id}/messages`, b.admin.auth, { kind: 'text', body: 'Kami tetap datang besok' }).expect(201);

    // Lifted: booking works again.
    const lifted = AdminAccountView.parse((await post(`/admin/accounts/${siti.userId}/unban`, sernus.auth, {}).expect(200)).body);
    expect(lifted.ban).toBeNull();
    expect(errorOf((await post(`/admin/accounts/${siti.userId}/unban`, sernus.auth, {}).expect(422)).body).code).toBe('NOT_BANNED');
    await a.book(siti.auth, '14:00').expect(201);

    // The note stays off the outbox and the admin log: ids and codes only.
    const log = await prisma.adminAuditEntry.findMany({ where: { targetId: siti.userId }, orderBy: [{ at: 'asc' }, { id: 'asc' }] });
    expect(log.map((e) => [e.action, e.adminId])).toEqual([
      ['account.warned', sernus.adminId],
      ['account.banned', sernus.adminId],
      ['account.unbanned', sernus.adminId],
    ]);
    expect(log[1]!.details).toEqual({ reason: 'abusive_behaviour' });
    const events = await prisma.outboxEvent.findMany({ where: { payload: { path: ['userId'], equals: siti.userId } } });
    expect(events.map((e) => e.type)).toEqual(expect.arrayContaining(['CustomerWarned', 'CustomerBanned', 'CustomerUnbanned']));
    expect(JSON.stringify(events.map((e) => e.payload))).not.toContain(NOTE);
    expect(JSON.stringify(log.map((e) => e.details))).not.toContain(NOTE);
  });
});
