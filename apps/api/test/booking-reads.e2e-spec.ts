import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import { ApiError, CustomerBooking, CustomerBookingCounts, CustomerBookingDetail, CustomerBookingPage, OperatorJobCard, ProviderBookingDetail, ProviderBookingPage, ProviderBusiness } from '@sernus/contracts';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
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

describe('Booking reads (e2e, roadmap 6.7)', () => {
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

  const member = async (orgId: string, role: 'admin' | 'operator') => {
    const who = await account('staff');
    const id = newId();
    await prisma.providerMember.create({ data: { id, orgId, userId: who.userId, role, joinedAt: new Date() } });
    return { ...who, memberId: id };
  };

  /** A live business open 08:00–17:00 every day with one hourly service; the Owner (takes jobs), an Admin (doesn't) and an Operator. */
  const business = async () => {
    const owner = await account('staff');
    const { id: orgId } = ProviderBusiness.parse((await http().post('/provider/business').set('authorization', owner.auth).expect(201)).body);
    const now = new Date();
    const ac = await prisma.category.findFirstOrThrow({ where: { slug: 'ac' } });
    const bekasi = await prisma.area.findFirstOrThrow({ where: { slug: 'bekasi' } });
    await prisma.providerOrg.update({
      where: { id: orgId },
      data: { name: `Reads ${orgId.slice(-6)}`, status: 'live', submittedAt: now, approvedAt: now, categoryId: ac.id, address: 'Jl. Ahmad Yani 1, Bekasi', lat: -6.24, lng: 106.99, areas: { create: [{ areaId: bekasi.id }] } },
    });
    await prisma.workingHours.deleteMany({ where: { orgId } });
    await prisma.workingHours.createMany({ data: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ orgId, weekday, opensMinute: 8 * 60, closesMinute: 17 * 60 })) });
    const serviceId = newId();
    await prisma.serviceListing.create({
      data: { id: serviceId, orgId, serviceType: 'standard', title: 'AC cleaning', price: 150_000, durationKind: 'hours', durationHours: 1, maxQuantity: 1, status: 'active', createdAt: now, updatedAt: now },
    });
    const { id: ownerMemberId } = await prisma.providerMember.findFirstOrThrow({ where: { orgId, role: 'owner' } });
    const admin = await member(orgId, 'admin');
    const operator = await member(orgId, 'operator');
    /** A Pending booking by a new customer (one ongoing service per customer and business), or by `customer`. */
    const book = async (time = '10:00', customer?: { auth: string; userId: string }) => {
      const who = customer ?? (await account('customer'));
      const booking = CustomerBooking.parse(
        (await http().post('/bookings').set('authorization', who.auth).set('idempotency-key', newId()).send({ services: [{ serviceId }], start: at(day(3), time), address: { address: 'Jl. Melati 12, Bekasi', ...PIN } }).expect(201)).body,
      );
      return { ...booking, customer: who };
    };
    return { orgId, serviceId, owner: { ...owner, memberId: ownerMemberId }, admin, operator, book };
  };

  const post = (path: string, auth: string, body: Record<string, unknown>) => http().post(path).set('authorization', auth).set('idempotency-key', newId()).send(body);
  const confirm = (auth: string, id: string, body: Record<string, unknown>) => post(`/provider/bookings/${id}/confirm`, auth, body);
  const outbox = async (type: string, match: Record<string, string>) => {
    const rows = await prisma.outboxEvent.findMany({ where: { type, AND: Object.entries(match).map(([k, v]) => ({ payload: { path: [k], equals: v } })) }, orderBy: { occurredAt: 'asc' } });
    return rows.map((row) => ({ eventId: row.id, type: row.type, payload: row.payload, occurredAt: row.occurredAt.toISOString() }));
  };


  const get = (path: string, auth: string) => http().get(path).set('authorization', auth);
  const code = (res: { body: unknown }) => errorOf(res.body).code;
  const ended = async (bookingId: string, to: string) => {
    for (const event of await outbox('BookingStatusChanged', { bookingId, to })) await app.get(OutboxHandlers).get('BookingStatusChanged', 'dispatch.end-assignments')!(event);
  };

  it('MB: the customer sees their card and detail; the provider sees it in New, then Scheduled with the operator', async () => {
    const { orgId, admin, operator, book } = await business();
    const booking = await book('10:00');
    const mine = CustomerBookingPage.parse((await get('/bookings?tab=active', booking.customer.auth).expect(200)).body);
    expect(mine.items).toEqual([
      expect.objectContaining({ id: booking.id, status: 'pending', provider: { orgId, name: `Reads ${orgId.slice(-6)}` }, confirmBy: booking.confirmBy, reschedule: null, cancellation: null }),
    ]);
    expect(mine.nextCursor).toBeNull();
    expect(mine.items[0]).not.toHaveProperty('adminFee');
    const before = CustomerBookingDetail.parse((await get(`/bookings/${booking.id}`, booking.customer.auth).expect(200)).body);
    expect(before).toMatchObject({ referenceNo: booking.referenceNo, version: 0, step: 1, operator: null, reschedule: null, cancellation: null });
    expect(before.timeline[0]).toMatchObject({ status: 'pending', by: { kind: 'customer', name: 'Siti Rahma', role: null } });

    const inbox = ProviderBookingPage.parse((await get('/provider/bookings?tab=new', admin.auth).expect(200)).body);
    expect(inbox.items.map((c) => [c.id, c.referenceNo, c.customer.name, c.operator])).toEqual([[booking.id, booking.referenceNo, 'Siti Rahma', null]]);

    await confirm(admin.auth, booking.id, { version: 0, memberId: operator.memberId }).expect(200);
    expect(ProviderBookingPage.parse((await get('/provider/bookings?tab=new', admin.auth).expect(200)).body).items).toEqual([]);
    const scheduled = ProviderBookingPage.parse((await get('/provider/bookings?tab=scheduled', admin.auth).expect(200)).body);
    expect(scheduled.items.map((c) => [c.id, c.operator])).toEqual([[booking.id, { memberId: operator.memberId, name: 'Siti Rahma' }]]);
    const after = CustomerBookingDetail.parse((await get(`/bookings/${booking.id}`, booking.customer.auth).expect(200)).body);
    expect(after).toMatchObject({ status: 'booked', step: 2, version: 1, operator: { name: 'Siti Rahma' } });
    expect(after.timeline[1]).toMatchObject({ status: 'booked', by: { kind: 'member', role: 'admin' } });
    const detail = ProviderBookingDetail.parse((await get(`/provider/bookings/${booking.id}`, admin.auth).expect(200)).body);
    expect(detail).toMatchObject({ adminFee: 5_000, operator: { memberId: operator.memberId } });
  });

  it('MB: a Booked booking with a reschedule request waiting moves to New, tagged', async () => {
    const { admin, operator, book } = await business();
    const booking = await book('10:00');
    await confirm(admin.auth, booking.id, { version: 0, memberId: operator.memberId }).expect(200);
    await post(`/bookings/${booking.id}/reschedule`, booking.customer.auth, { version: 1, start: at(day(3), '14:00') }).expect(200);
    const inbox = ProviderBookingPage.parse((await get('/provider/bookings?tab=new', admin.auth).expect(200)).body);
    expect(inbox.items).toEqual([expect.objectContaining({ id: booking.id, status: 'booked', reschedule: expect.objectContaining({ status: 'pending', startsAt: at(day(3), '14:00') }) })]);
    expect(ProviderBookingPage.parse((await get('/provider/bookings?tab=scheduled', admin.auth).expect(200)).body).items).toEqual([]);
    await post(`/bookings/${booking.id}/reschedule/withdraw`, booking.customer.auth, { version: 2 }).expect(200);
    await post(`/bookings/${booking.id}/reschedule`, booking.customer.auth, { version: 3, start: at(day(3), '15:00') }).expect(200);
    const detail = CustomerBookingDetail.parse((await get(`/bookings/${booking.id}`, booking.customer.auth).expect(200)).body);
    expect(detail.reschedule).toMatchObject({ status: 'pending', startsAt: at(day(3), '15:00') });
  });

  it('MB: pages with a cursor, soonest first; a made-up cursor is INVALID_CURSOR', async () => {
    const { owner, book } = await business();
    const ids = [(await book('09:00')).id, (await book('11:00')).id, (await book('13:00')).id];
    const first = ProviderBookingPage.parse((await get('/provider/bookings?tab=new&limit=2', owner.auth).expect(200)).body);
    expect(first.items.map((c) => c.id)).toEqual(ids.slice(0, 2));
    const rest = ProviderBookingPage.parse((await get(`/provider/bookings?tab=new&limit=2&cursor=${first.nextCursor}`, owner.auth).expect(200)).body);
    expect(rest).toEqual({ items: [expect.objectContaining({ id: ids[2] })], nextCursor: null });
    expect(code(await get('/provider/bookings?tab=new&cursor=bm9wZQ', owner.auth).expect(422))).toBe('INVALID_CURSOR');
    // Two at the same start (the Owner and the Operator take jobs): the id breaks the tie, one a page.
    const twin = (await book('09:00')).id;
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const page = ProviderBookingPage.parse((await get(`/provider/bookings?tab=new&limit=1${cursor ? `&cursor=${cursor}` : ''}`, owner.auth).expect(200)).body);
      seen.push(...page.items.map((c) => c.id));
      cursor = page.nextCursor;
    } while (cursor);
    expect(seen).toEqual([...[ids[0]!, twin].sort(), ids[1], ids[2]]);
    expect(code(await get('/provider/bookings?tab=new&limit=51', owner.auth).expect(400))).toBe('VALIDATION_FAILED');
  });

  it('MB: Past shows who cancelled and why; others get not found; an operator has no inbox', async () => {
    const { admin, operator, book } = await business();
    const other = await business();
    const booking = await book('10:00');
    await post(`/bookings/${booking.id}/cancel`, booking.customer.auth, { version: 0, reason: 'changed_plans', note: 'Going away' }).expect(200);
    expect(CustomerBookingPage.parse((await get('/bookings?tab=active', booking.customer.auth).expect(200)).body).items).toEqual([]);
    const past = CustomerBookingPage.parse((await get('/bookings?tab=past&filter=cancelled', booking.customer.auth).expect(200)).body);
    expect(past.items.map((c) => [c.id, c.cancellation])).toEqual([[booking.id, 'by_customer']]);
    expect(CustomerBookingPage.parse((await get('/bookings?tab=past&filter=completed', booking.customer.auth).expect(200)).body).items).toEqual([]);
    const detail = ProviderBookingDetail.parse((await get(`/provider/bookings/${booking.id}`, admin.auth).expect(200)).body);
    expect(detail).toMatchObject({ step: null, cancellation: { kind: 'by_customer', reasonCode: 'changed_plans', reason: 'Going away', by: { kind: 'customer', name: 'Siti Rahma' } } });

    expect(CustomerBookingCounts.parse((await get('/bookings/counts', booking.customer.auth).expect(200)).body)).toEqual({ active: 0, paymentDue: 0, past: { all: 1, completed: 0, cancelled: 1 } });

    const stranger = await account('customer');
    expect(CustomerBookingCounts.parse((await get('/bookings/counts', stranger.auth).expect(200)).body)).toEqual({ active: 0, paymentDue: 0, past: { all: 0, completed: 0, cancelled: 0 } });
    await get('/bookings/counts', admin.auth).expect(403);
    expect(code(await get(`/provider/bookings/${booking.id}`, other.admin.auth).expect(404))).toBe('NOT_FOUND');
    await get('/provider/bookings?tab=new', operator.auth).expect(403);
    await get('/bookings?tab=active', admin.auth).expect(403);
  });

  it('MJ: the operator sees their job in Upcoming, then Today, then Done once cancelled', async () => {
    const { admin, owner, operator, book } = await business();
    const booking = await book('10:00');
    await confirm(admin.auth, booking.id, { version: 0, memberId: operator.memberId }).expect(200);
    const theirs = await book('13:00');
    await confirm(admin.auth, theirs.id, { version: 0, memberId: owner.memberId }).expect(200);
    const jobs = async (tab: string) => (await get(`/provider/jobs?tab=${tab}`, operator.auth).expect(200)).body.map((j: unknown) => OperatorJobCard.parse(j));
    expect((await jobs('upcoming')).map((j: OperatorJobCard) => [j.id, j.referenceNo, j.customer.name, j.ending])).toEqual([[booking.id, booking.referenceNo, 'Siti Rahma', null]]);
    expect(await jobs('today')).toEqual([]);
    expect(await get('/provider/jobs?tab=upcoming', admin.auth).expect(200).then((r) => r.body)).toEqual([]);

    await prisma.booking.update({ where: { id: booking.id }, data: { scheduledAt: new Date(Date.now() + 3 * 3_600_000) } });
    const today = await jobs('today');
    // Late in the evening, three hours ahead may already be tomorrow in Bekasi.
    const isToday = localDate(new Date(Date.now() + 3 * 3_600_000), ZONE) === localDate(new Date(), ZONE);
    expect(today.map((j: OperatorJobCard) => j.id)).toEqual(isToday ? [booking.id] : []);

    await prisma.booking.update({ where: { id: booking.id }, data: { scheduledAt: new Date(at(day(3), '10:00')) } });
    await post(`/provider/bookings/${booking.id}/cancel`, admin.auth, { version: 1, reason: 'Van broke down' }).expect(200);
    await ended(booking.id, 'cancelled');
    // The cancelled booking still names who had the job.
    expect(ProviderBookingDetail.parse((await get(`/provider/bookings/${booking.id}`, admin.auth).expect(200)).body).operator).toEqual({ memberId: operator.memberId, name: 'Siti Rahma' });
    expect(await jobs('upcoming')).toEqual([]);
    // Done counts jobs from the last 30 days by their start; this one is still ahead, so move it back.
    await prisma.booking.update({ where: { id: booking.id }, data: { scheduledAt: new Date(Date.now() - 3_600_000) } });
    expect((await jobs('done')).map((j: OperatorJobCard) => [j.id, j.ending])).toEqual([[booking.id, 'cancelled_by_provider']]);
  });
});
