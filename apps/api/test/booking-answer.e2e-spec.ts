import type { INestApplication } from '@nestjs/common';
import { getQueueToken } from '@nestjs/bullmq';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import { ApiError, BookingChange, CustomerBooking, ProviderBusiness } from '@sernus/contracts';
import type { Queue } from 'bullmq';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { USER_ACCOUNT_REPOSITORY, type UserAccountRepository } from '../src/modules/identity/application/ports/user-account.repository.js';
import { SessionIssuer } from '../src/modules/identity/application/session-issuer.js';
import { newId } from '../src/shared/domain/id.js';
import { addDays, localDate } from '../src/shared/domain/zoned-time.js';
import { OutboxHandlers } from '../src/shared/infrastructure/outbox/outbox-handlers.js';
import { PrismaService } from '../src/shared/infrastructure/prisma/prisma.service.js';
import { QueueName } from '../src/shared/infrastructure/queues/queue-names.js';
import { aUser } from './builders/user.builder.js';

// Requires Postgres (migrated) and Redis from `pnpm infra:up`. Real clock: bookings are a few days ahead.

const errorOf = (body: unknown) => ApiError.parse(body).error;
const ZONE = 'Asia/Jakarta';
const PIN = { lat: -6.241, lng: 106.992 };

describe('Confirm or decline (e2e, roadmap 6.3)', () => {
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

  /** A live business in Bekasi open 08:00–17:00 every day with one hourly service, and a Pending booking on it. */
  const pendingBooking = async () => {
    const owner = await account('staff');
    const { id: orgId } = ProviderBusiness.parse((await http().post('/provider/business').set('authorization', owner.auth).expect(201)).body);
    const now = new Date();
    const ac = await prisma.category.findFirstOrThrow({ where: { slug: 'ac' } });
    const bekasi = await prisma.area.findFirstOrThrow({ where: { slug: 'bekasi' } });
    await prisma.providerOrg.update({
      where: { id: orgId },
      data: { name: `Answer ${orgId.slice(-6)}`, status: 'live', submittedAt: now, approvedAt: now, categoryId: ac.id, address: 'Jl. Ahmad Yani 1, Bekasi', lat: -6.24, lng: 106.99, areas: { create: [{ areaId: bekasi.id }] } },
    });
    await prisma.workingHours.deleteMany({ where: { orgId } });
    await prisma.workingHours.createMany({ data: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ orgId, weekday, opensMinute: 8 * 60, closesMinute: 17 * 60 })) });
    const serviceId = newId();
    await prisma.serviceListing.create({
      data: { id: serviceId, orgId, serviceType: 'standard', title: 'AC cleaning', price: 150_000, durationKind: 'hours', durationHours: 1, maxQuantity: 1, status: 'active', createdAt: now, updatedAt: now },
    });
    const customer = await account('customer');
    const start = at(day(3), '10:00');
    const booking = CustomerBooking.parse(
      (await http().post('/bookings').set('authorization', customer.auth).set('idempotency-key', newId()).send({ services: [{ serviceId }], start, address: { address: 'Jl. Melati 12, Bekasi', ...PIN } }).expect(201)).body,
    );
    const { id: ownerMemberId } = await prisma.providerMember.findFirstOrThrow({ where: { orgId, role: 'owner' } });
    return { orgId, owner, ownerMemberId, serviceId, customer, booking, start };
  };

  const member = async (orgId: string, role: 'admin' | 'operator') => {
    const who = await account('staff');
    await prisma.providerMember.create({ data: { id: newId(), orgId, userId: who.userId, role, joinedAt: new Date() } });
    return who;
  };

  /** Confirm (6.4: with an operator; the Owner takes jobs from the start). */
  const confirm = (auth: string, id: string, body: Record<string, unknown>) =>
    http().post(`/provider/bookings/${id}/confirm`).set('authorization', auth).set('idempotency-key', newId()).send(body);
  const decline = (auth: string, id: string, body: Record<string, unknown>) =>
    http().post(`/provider/bookings/${id}/decline`).set('authorization', auth).set('idempotency-key', newId()).send(body);

  it('LC-01: the Owner confirms a Pending booking; history names them and the auto-cancel job goes', async () => {
    const { owner, ownerMemberId, booking } = await pendingBooking();
    const queue = app.get<Queue>(getQueueToken(QueueName.BookingTimers));
    const handlers = app.get(OutboxHandlers);
    const event = async (type: string, match: Record<string, string>) => {
      const row = await prisma.outboxEvent.findFirstOrThrow({
        where: { type, AND: Object.entries(match).map(([k, v]) => ({ payload: { path: [k], equals: v } })) },
      });
      return { eventId: row.id, type: row.type, payload: row.payload, occurredAt: row.occurredAt.toISOString() };
    };
    try {
      await handlers.get('BookingCreated', 'booking.schedule-timers')!(await event('BookingCreated', { bookingId: booking.id }));
      expect(await queue.getJob(`auto-cancel_${booking.id}`)).toBeDefined();

      expect(BookingChange.parse((await confirm(owner.auth, booking.id, { version: 0, memberId: ownerMemberId }).expect(200)).body)).toEqual({ id: booking.id, status: 'booked', version: 1, operatorMemberId: ownerMemberId });
      expect(await prisma.bookingStatusHistory.findFirst({ where: { bookingId: booking.id, to: 'booked' } })).toMatchObject({ from: 'pending', actorKind: 'member', actorId: owner.userId, actorRole: 'owner' });

      const changed = await event('BookingStatusChanged', { bookingId: booking.id, to: 'booked' });
      const clear = handlers.get('BookingStatusChanged', 'booking.clear-timers')!;
      await clear(changed);
      await clear(changed); // at least once
      expect(await queue.getJob(`auto-cancel_${booking.id}`)).toBeUndefined();
    } finally {
      for (const job of (await queue.getDelayed()).filter((j) => j.data.bookingId === booking.id)) await job.remove();
    }
  });

  it('an Admin may confirm; an Operator, a customer and another business may not', async () => {
    const { orgId, ownerMemberId, booking } = await pendingBooking();
    const operator = await member(orgId, 'operator');
    expect(errorOf((await confirm(operator.auth, booking.id, { version: 0, memberId: ownerMemberId }).expect(403)).body).code).toBe('FORBIDDEN');
    const other = await pendingBooking();
    expect(errorOf((await confirm(other.owner.auth, booking.id, { version: 0, memberId: ownerMemberId }).expect(404)).body).code).toBe('NOT_FOUND');
    expect((await confirm(other.customer.auth, booking.id, { version: 0, memberId: ownerMemberId })).status).toBe(403);
    const admin = await member(orgId, 'admin');
    await confirm(admin.auth, booking.id, { version: 0, memberId: ownerMemberId }).expect(200);
  });

  it('LC-03: decline needs a reason; it cancels, keeps the reason in the history and frees the slot', async () => {
    const { owner, ownerMemberId, serviceId, booking, start } = await pendingBooking();
    expect(errorOf((await decline(owner.auth, booking.id, { version: 0, reason: '  ' }).expect(400)).body).code).toBe('VALIDATION_FAILED');
    expect(BookingChange.parse((await decline(owner.auth, booking.id, { version: 0, reason: 'Fully booked that day' }).expect(200)).body)).toMatchObject({ status: 'cancelled', version: 1 });
    expect(await prisma.bookingStatusHistory.findFirst({ where: { bookingId: booking.id, to: 'cancelled' } })).toMatchObject({ reason: 'Fully booked that day', actorId: owner.userId });
    const event = await prisma.outboxEvent.findFirstOrThrow({ where: { type: 'BookingStatusChanged', payload: { path: ['bookingId'], equals: booking.id }, AND: { payload: { path: ['to'], equals: 'cancelled' } } } });
    expect(event.payload).toMatchObject({ cancellation: 'declined' });
    expect(JSON.stringify(event.payload)).not.toContain('Fully booked');
    expect(await prisma.slotHold.count({ where: { bookingId: booking.id, releasedAt: null } })).toBe(0);
    // Declined is final, and the time is free for someone else.
    expect(errorOf((await confirm(owner.auth, booking.id, { version: 1, memberId: ownerMemberId }).expect(422)).body).code).toBe('INVALID_TRANSITION');
    const next = await account('customer');
    await http().post('/bookings').set('authorization', next.auth).set('idempotency-key', newId()).send({ services: [{ serviceId }], start, address: { address: 'Jl. Melati 12, Bekasi', ...PIN } }).expect(201);
  });

  it('a screen with an older version gets 409; confirm and decline at once: exactly one wins', async () => {
    const { orgId, owner, ownerMemberId, booking } = await pendingBooking();
    expect(errorOf((await confirm(owner.auth, booking.id, { version: 3, memberId: ownerMemberId }).expect(409)).body).code).toBe('CONFLICT');
    const admin = await member(orgId, 'admin');
    const results = await Promise.all([confirm(owner.auth, booking.id, { version: 0, memberId: ownerMemberId }), decline(admin.auth, booking.id, { version: 0, reason: 'No one free' })]);
    expect(results.map((r) => r.status).sort((a, b) => a - b)).toEqual([200, 409]);
    expect(await prisma.bookingStatusHistory.count({ where: { bookingId: booking.id } })).toBe(2);
  });

  it('confirm is refused from 1 hour before the start (CONFIRM_TOO_LATE); decline still works', async () => {
    const { owner, ownerMemberId, booking } = await pendingBooking();
    await prisma.booking.update({ where: { id: booking.id }, data: { scheduledAt: new Date(Date.now() + 30 * 60_000), endsAt: new Date(Date.now() + 90 * 60_000) } });
    expect(errorOf((await confirm(owner.auth, booking.id, { version: 0, memberId: ownerMemberId }).expect(422)).body).code).toBe('CONFIRM_TOO_LATE');
    await decline(owner.auth, booking.id, { version: 0, reason: 'Too late to send someone' }).expect(200);
  });

  it('a service can’t be paused while a booking for it waits for an answer; it can once confirmed', async () => {
    const { owner, ownerMemberId, serviceId, booking } = await pendingBooking();
    const pause = () => http().post(`/provider/services/${serviceId}/pause`).set('authorization', owner.auth).set('idempotency-key', newId()).send();
    expect(errorOf((await pause().expect(422)).body)).toMatchObject({ code: 'SERVICE_HAS_PENDING', details: { bookingIds: [booking.id] } });
    await confirm(owner.auth, booking.id, { version: 0, memberId: ownerMemberId }).expect(200);
    expect((await pause()).status).toBeLessThan(300);
  });
});
