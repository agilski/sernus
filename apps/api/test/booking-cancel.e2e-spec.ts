import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import { ApiError, BookingChange, CustomerBooking, ProviderBusiness } from '@sernus/contracts';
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

describe('Cancel (e2e, roadmap 6.5)', () => {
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
      data: { name: `Cancel ${orgId.slice(-6)}`, status: 'live', submittedAt: now, approvedAt: now, categoryId: ac.id, address: 'Jl. Ahmad Yani 1, Bekasi', lat: -6.24, lng: 106.99, areas: { create: [{ areaId: bekasi.id }] } },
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
    return { orgId, owner: { ...owner, memberId: ownerMemberId }, admin, operator, book };
  };

  const post = (path: string, auth: string, body: Record<string, unknown>) => http().post(path).set('authorization', auth).set('idempotency-key', newId()).send(body);
  const confirm = (auth: string, id: string, body: Record<string, unknown>) => post(`/provider/bookings/${id}/confirm`, auth, body);
  const active = (bookingId: string) => prisma.assignment.findMany({ where: { bookingId, endedAt: null }, select: { memberId: true } });
  const outbox = async (type: string, match: Record<string, string>) => {
    const rows = await prisma.outboxEvent.findMany({ where: { type, AND: Object.entries(match).map(([k, v]) => ({ payload: { path: [k], equals: v } })) }, orderBy: { occurredAt: 'asc' } });
    return rows.map((row) => ({ eventId: row.id, type: row.type, payload: row.payload, occurredAt: row.occurredAt.toISOString() }));
  };


  const cancelAsCustomer = (auth: string, id: string, body: Record<string, unknown>) => post(`/bookings/${id}/cancel`, auth, body);
  const cancelAsProvider = (auth: string, id: string, body: Record<string, unknown>) => post(`/provider/bookings/${id}/cancel`, auth, body);
  const lastHistory = (bookingId: string) => prisma.bookingStatusHistory.findFirstOrThrow({ where: { bookingId }, orderBy: { at: 'desc' } });

  it('RC-07: the customer cancels a Booked booking with a picked reason; the slot, the job and the one ongoing service are freed', async () => {
    const { admin, operator, book } = await business();
    const booking = await book();
    await confirm(admin.auth, booking.id, { version: 0, memberId: operator.memberId }).expect(200);
    expect(BookingChange.parse((await cancelAsCustomer(booking.customer.auth, booking.id, { version: 1, reason: 'other', note: 'Moving house' }).expect(200)).body)).toEqual({
      id: booking.id,
      status: 'cancelled',
      version: 2,
      operatorMemberId: null,
    });
    expect(await lastHistory(booking.id)).toMatchObject({ from: 'booked', to: 'cancelled', actorKind: 'customer', actorId: booking.customer.userId, reasonCode: 'other', reason: 'Moving house' });
    expect(await prisma.slotHold.count({ where: { bookingId: booking.id, releasedAt: null } })).toBe(0);
    const [changed] = await outbox('BookingStatusChanged', { bookingId: booking.id, to: 'cancelled' });
    expect(changed?.payload).toMatchObject({ cancellation: 'by_customer' });
    expect(JSON.stringify(changed?.payload)).not.toContain('Moving house');
    await app.get(OutboxHandlers).get('BookingStatusChanged', 'dispatch.end-assignments')!(changed!);
    expect(await active(booking.id)).toEqual([]);
    // The same customer can book this business again, at the same time.
    await book('10:00', booking.customer);
  });

  it('RC-08: no reason, or one not on the sheet, is refused; a Pending booking cancels with its slot', async () => {
    const { book } = await business();
    const booking = await book();
    expect(errorOf((await cancelAsCustomer(booking.customer.auth, booking.id, { version: 0 }).expect(400)).body).code).toBe('VALIDATION_FAILED');
    expect(errorOf((await cancelAsCustomer(booking.customer.auth, booking.id, { version: 0, reason: 'too expensive' }).expect(400)).body).code).toBe('VALIDATION_FAILED');
    await cancelAsCustomer(booking.customer.auth, booking.id, { version: 0, reason: 'changed_plans' }).expect(200);
    expect(await lastHistory(booking.id)).toMatchObject({ from: 'pending', reasonCode: 'changed_plans', reason: null });
    expect(await prisma.slotHold.count({ where: { bookingId: booking.id, releasedAt: null } })).toBe(0);
  });

  it('RC-06: locked within 2 hours of the start and from On the way; someone else’s booking is not found', async () => {
    const { owner, book } = await business();
    const booking = await book();
    const stranger = await account('customer');
    expect(errorOf((await cancelAsCustomer(stranger.auth, booking.id, { version: 0, reason: 'changed_plans' }).expect(404)).body).code).toBe('NOT_FOUND');
    expect((await cancelAsCustomer(owner.auth, booking.id, { version: 0, reason: 'changed_plans' })).status).toBe(403);
    await confirm(owner.auth, booking.id, { version: 0, memberId: owner.memberId }).expect(200);
    await prisma.booking.update({ where: { id: booking.id }, data: { scheduledAt: new Date(Date.now() + 2 * 3_600_000 - 60_000), endsAt: new Date(Date.now() + 3 * 3_600_000) } });
    expect(errorOf((await cancelAsCustomer(booking.customer.auth, booking.id, { version: 1, reason: 'changed_plans' }).expect(422)).body).code).toBe('BOOKING_LOCKED');
    expect(errorOf((await cancelAsProvider(owner.auth, booking.id, { version: 1, reason: 'Operator sick' }).expect(422)).body).code).toBe('BOOKING_LOCKED');
    await prisma.booking.update({ where: { id: booking.id }, data: { status: 'on_the_way', scheduledAt: new Date(Date.now() + 24 * 3_600_000), endsAt: new Date(Date.now() + 25 * 3_600_000) } });
    expect(errorOf((await cancelAsCustomer(booking.customer.auth, booking.id, { version: 1, reason: 'changed_plans' }).expect(422)).body)).toMatchObject({ code: 'INVALID_TRANSITION', details: { status: 'on_the_way' } });
    expect(await prisma.slotHold.count({ where: { bookingId: booking.id, releasedAt: null } })).toBe(1);
  });

  it('RC-09: the Owner or an Admin cancels a Booked booking with their reason; a Pending one is declined; an Operator may not', async () => {
    const { admin, operator, book } = await business();
    const booking = await book();
    expect(errorOf((await cancelAsProvider(admin.auth, booking.id, { version: 0, reason: 'Busy' }).expect(422)).body).code).toBe('USE_DECLINE');
    await confirm(admin.auth, booking.id, { version: 0, memberId: operator.memberId }).expect(200);
    expect(errorOf((await cancelAsProvider(operator.auth, booking.id, { version: 1, reason: 'Sick' }).expect(403)).body).code).toBe('FORBIDDEN');
    expect(errorOf((await cancelAsProvider(admin.auth, booking.id, { version: 1, reason: '  ' }).expect(400)).body).code).toBe('VALIDATION_FAILED');
    await cancelAsProvider(admin.auth, booking.id, { version: 1, reason: 'Our technician is sick' }).expect(200);
    expect(await lastHistory(booking.id)).toMatchObject({ actorKind: 'member', actorId: admin.userId, actorRole: 'admin', reason: 'Our technician is sick', reasonCode: null });
    expect((await outbox('BookingStatusChanged', { bookingId: booking.id, to: 'cancelled' }))[0]?.payload).toMatchObject({ cancellation: 'by_provider' });
    const other = await business();
    expect(errorOf((await cancelAsProvider(other.owner.auth, booking.id, { version: 2, reason: 'x' }).expect(404)).body).code).toBe('NOT_FOUND');
  });

  it('the customer and an Admin cancel at once: exactly one wins, the other gets 409', async () => {
    const { admin, owner, book } = await business();
    const booking = await book();
    await confirm(owner.auth, booking.id, { version: 0, memberId: owner.memberId }).expect(200);
    const results = await Promise.all([
      cancelAsCustomer(booking.customer.auth, booking.id, { version: 1, reason: 'changed_plans' }),
      cancelAsProvider(admin.auth, booking.id, { version: 1, reason: 'Operator sick' }),
    ]);
    expect(results.map((r) => r.status).sort((a, b) => a - b)).toEqual([200, 409]);
    expect(await prisma.bookingStatusHistory.count({ where: { bookingId: booking.id, to: 'cancelled' } })).toBe(1);
  });
});
