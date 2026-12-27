import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import { ApiError, BookingUpdate, BookingUpdatesPage, CustomerBooking, ProviderBusiness, SocketAck } from '@sernus/contracts';
import { io, type Socket as ClientSocket } from 'socket.io-client';
import type { AddressInfo } from 'node:net';
import { ConfigService } from '@nestjs/config';
import type { Server as HttpServer } from 'node:http';
import type { Env } from '../src/config/env.js';
import { RedisIoAdapter } from '../src/shared/infrastructure/realtime/redis-io.adapter.js';
import { RealtimeGateway } from '../src/modules/messaging/presentation/realtime.gateway.js';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { USER_ACCOUNT_REPOSITORY, type UserAccountRepository } from '../src/modules/identity/application/ports/user-account.repository.js';
import { SessionIssuer } from '../src/modules/identity/application/session-issuer.js';
import { PRESENCE, type Presence } from '../src/shared/application/presence.port.js';
import { newId } from '../src/shared/domain/id.js';
import { addDays, localDate } from '../src/shared/domain/zoned-time.js';
import { OutboxHandlers } from '../src/shared/infrastructure/outbox/outbox-handlers.js';
import { PrismaService } from '../src/shared/infrastructure/prisma/prisma.service.js';
import { aUser } from './builders/user.builder.js';

// Requires Postgres (migrated) and Redis from `pnpm infra:up`. Real clock: bookings are a few days ahead.

const errorOf = (body: unknown) => ApiError.parse(body).error;
const ZONE = 'Asia/Jakarta';
const PIN = { lat: -6.241, lng: 106.992 };

describe('Live updates (e2e, roadmap 7.1)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let url: string;
  const open: ClientSocket[] = [];
  const http = () => request(app.getHttpServer());
  const day = (n: number) => addDays(localDate(new Date(), ZONE), n);
  const at = (date: string, time: string) => new Date(`${date}T${time}:00+07:00`).toISOString();

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ThrottlerGuard)
      .useValue({ canActivate: () => true })
      .compile();
    app = moduleRef.createNestApplication();
    const adapter = new RedisIoAdapter(app, app.get<ConfigService<Env, true>>(ConfigService).get('REDIS_URL', { infer: true }), ['http://localhost:3001']);
    adapter.connectToRedis();
    app.useWebSocketAdapter(adapter);
    await app.listen(0, '127.0.0.1');
    url = `http://127.0.0.1:${((app.getHttpServer() as unknown as HttpServer).address() as AddressInfo).port}`;
    prisma = app.get(PrismaService);
  });

  afterEach(() => {
    for (const s of open.splice(0)) s.disconnect();
  });

  afterAll(async () => {
    await app.close();
  });

  const account = async (kind: 'staff' | 'customer' | 'admin') => {
    const digits = String(Math.floor(Math.random() * 1e9)).padStart(9, '0');
    const user = aUser().withId(newId()).withKind(kind).withPhone(`+62817${digits}`).verified().build();
    await app.get<UserAccountRepository>(USER_ACCOUNT_REPOSITORY).save(user);
    const { accessToken, refreshToken } = await app.get(SessionIssuer).start(user);
    return { userId: user.id, auth: `Bearer ${accessToken}`, token: accessToken, refreshToken };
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
      data: { name: `Live ${orgId.slice(-6)}`, status: 'live', submittedAt: now, approvedAt: now, categoryId: ac.id, address: 'Jl. Ahmad Yani 1, Bekasi', lat: -6.24, lng: 106.99, areas: { create: [{ areaId: bekasi.id }] } },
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
    const book = async (time = '10:00', customer?: { auth: string; userId: string; token: string }) => {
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
  const live = async (bookingId: string, to: string) => {
    for (const event of await outbox('BookingStatusChanged', { bookingId, to })) await app.get(OutboxHandlers).get('BookingStatusChanged', 'booking.live-status')!(event);
  };
  const ended = async (bookingId: string, to: string) => {
    for (const event of await outbox('BookingStatusChanged', { bookingId, to })) await app.get(OutboxHandlers).get('BookingStatusChanged', 'dispatch.end-assignments')!(event);
  };

  /** A connected socket; a round trip makes sure the server has put it in its rooms. */
  const connect = async (who: { token: string }) => {
    const socket = io(url, { transports: ['websocket'], forceNew: true, reconnection: false, auth: { token: who.token } });
    open.push(socket);
    await new Promise<void>((resolve, reject) => {
      socket.once('connect', () => resolve());
      socket.once('connect_error', reject);
    });
    await socket.timeout(3000).emitWithAck('booking.unsubscribe', { bookingId: newId() });
    return socket;
  };
  const refusal = (auth: Record<string, unknown>) =>
    new Promise<unknown>((resolve) => {
      const socket = io(url, { transports: ['websocket'], forceNew: true, reconnection: false, auth });
      open.push(socket);
      socket.once('connect', () => resolve('connected'));
      socket.once('connect_error', (e: Error & { data?: { code?: string } }) => resolve(e.data?.code));
    });
  /** Everything `event` brings within a moment. */
  const collect = (socket: ClientSocket, event = 'booking.status_changed') => {
    const got: unknown[] = [];
    socket.on(event, (p: unknown) => got.push(p));
    return got;
  };
  const settle = () => new Promise((r) => setTimeout(r, 300));
  const until = async (check: () => boolean, ms = 3000) => {
    const end = Date.now() + ms;
    while (!check()) {
      if (Date.now() > end) throw new Error('timed out');
      await new Promise((r) => setTimeout(r, 25));
    }
  };
  const subscribe = (socket: ClientSocket, bookingId: unknown) => socket.timeout(3000).emitWithAck('booking.subscribe', { bookingId }).then((a: unknown) => SocketAck.parse(a));
  const dropped = (socket: ClientSocket) => new Promise<string>((resolve) => (socket.disconnected ? resolve('already') : socket.once('disconnect', (reason) => resolve(reason))));

  it('RT-01: a socket needs a working access token', async () => {
    expect(await refusal({})).toBe('UNAUTHENTICATED');
    expect(await refusal({ token: 'not-a-token' })).toBe('UNAUTHENTICATED');
    const who = await account('customer');
    await post('/auth/log-out', '', { refreshToken: who.refreshToken }).expect(204);
    expect(await refusal({ token: who.token })).toBe('SESSION_ENDED');
    // Sernus admin accounts have no socket.
    expect(await refusal({ token: (await account('admin')).token })).toBe('FORBIDDEN');
  });

  it('RT-02: a status change reaches the customer and the Owner and Admins, not other operators', async () => {
    const { owner, admin, operator, book } = await business();
    const booking = await book('10:00');
    const [customerSocket, adminSocket, ownerSocket, operatorSocket] = await Promise.all([connect(booking.customer), connect(admin), connect(owner), connect(operator)]);
    const [toCustomer, toAdmin, toOwner, toOperator] = [collect(customerSocket), collect(adminSocket), collect(ownerSocket), collect(operatorSocket)];
    await confirm(admin.auth, booking.id, { version: 0, memberId: operator.memberId }).expect(200);
    await live(booking.id, 'booked');
    await until(() => toCustomer.length === 1 && toAdmin.length === 1 && toOwner.length === 1);
    const update = BookingUpdate.parse(toCustomer[0]);
    expect(update).toMatchObject({ bookingId: booking.id, from: 'pending', to: 'booked' });
    expect(toAdmin[0]).toEqual(toCustomer[0]);
    await settle();
    expect(toOperator).toEqual([]);
  });

  it('RT-03: a booking room is for its customer, its business’s Owner and Admins, and the operator while the job is theirs', async () => {
    const { owner, admin, operator, book } = await business();
    const other = await business();
    const booking = await book('10:00');
    const stranger = await account('customer');
    const [operatorSocket, strangerSocket, otherAdminSocket, adminSocket] = await Promise.all([connect(operator), connect(stranger), connect(other.admin), connect(admin)]);
    expect(await subscribe(strangerSocket, booking.id)).toEqual({ ok: false, error: { code: 'NOT_FOUND' } });
    expect(await subscribe(otherAdminSocket, booking.id)).toEqual({ ok: false, error: { code: 'NOT_FOUND' } });
    expect(await subscribe(operatorSocket, booking.id)).toEqual({ ok: false, error: { code: 'NOT_FOUND' } });
    expect(await subscribe(operatorSocket, 'nope')).toEqual({ ok: false, error: { code: 'VALIDATION_FAILED' } });
    expect(await subscribe(adminSocket, booking.id)).toEqual({ ok: true });

    await confirm(admin.auth, booking.id, { version: 0, memberId: operator.memberId }).expect(200);
    expect(await subscribe(operatorSocket, booking.id)).toEqual({ ok: true });
    const toOperator = collect(operatorSocket);

    // Handed to the Owner: the minute's re-check takes the operator out of the room.
    await post(`/provider/bookings/${booking.id}/assign`, admin.auth, { version: 1, memberId: owner.memberId }).expect(200);
    await ended(booking.id, 'cancelled');
    await app.get(RealtimeGateway).sweep();
    await post(`/provider/bookings/${booking.id}/cancel`, admin.auth, { version: 1, reason: 'Van broke down' }).expect(200);
    await live(booking.id, 'cancelled');
    await settle();
    expect(toOperator).toEqual([]);
  });

  it('RT-04: logging out drops that device’s sockets at once; log out of all devices drops them all', async () => {
    const who = await account('customer');
    const { accessToken: secondToken, refreshToken: secondRefresh } = await app.get(SessionIssuer).start((await app.get<UserAccountRepository>(USER_ACCOUNT_REPOSITORY).findById(who.userId))!);
    const first = await connect(who);
    const second = await connect({ token: secondToken });
    const firstGone = dropped(first);
    await post('/auth/log-out', '', { refreshToken: who.refreshToken }).expect(204);
    expect(await firstGone).toBe('io server disconnect');
    await settle();
    expect(second.connected).toBe(true);
    const secondGone = dropped(second);
    await post('/auth/log-out-all', '', { refreshToken: secondRefresh }).expect(204);
    expect(await secondGone).toBe('io server disconnect');
  });

  it('RT-05: the minute’s re-check drops sockets whose session expired or whose role changed', async () => {
    const { admin } = await business();
    const customer = await account('customer');
    const [adminSocket, customerSocket] = await Promise.all([connect(admin), connect(customer)]);
    const adminGone = dropped(adminSocket);
    const customerGone = dropped(customerSocket);
    await prisma.providerMember.update({ where: { id: admin.memberId }, data: { role: 'operator' } });
    await prisma.session.updateMany({ where: { userId: customer.userId }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await app.get(RealtimeGateway).sweep();
    expect(await adminGone).toBe('io server disconnect');
    expect(await customerGone).toBe('io server disconnect');
  });

  it('RT-08: a connected app counts as present (no push to it, 10.2) until its socket closes', async () => {
    const customer = await account('customer');
    const sessionId = (await prisma.session.findFirstOrThrow({ where: { userId: customer.userId } })).id;
    const presence = app.get<Presence>(PRESENCE);
    expect(await presence.connected([sessionId])).toEqual(new Set());
    const socket = await connect(customer);
    expect(await presence.connected([sessionId])).toEqual(new Set([sessionId]));
    await app.get(RealtimeGateway).sweep();
    expect(await presence.connected([sessionId])).toEqual(new Set([sessionId]));
    socket.disconnect();
    const end = Date.now() + 3000;
    while ((await presence.connected([sessionId])).size > 0 && Date.now() < end) await new Promise((r) => setTimeout(r, 25));
    expect(await presence.connected([sessionId])).toEqual(new Set());
  });

  it('RT-06: after a dropped socket the apps catch up from the last update id they saw', async () => {
    const { admin, operator, book } = await business();
    const booking = await book('10:00');
    const socket = await connect(booking.customer);
    const got = collect(socket);
    await confirm(admin.auth, booking.id, { version: 0, memberId: operator.memberId }).expect(200);
    await live(booking.id, 'booked');
    await until(() => got.length === 1);
    const seen = BookingUpdate.parse(got[0]);
    socket.disconnect();
    await post(`/provider/bookings/${booking.id}/cancel`, admin.auth, { version: 1, reason: 'Van broke down' }).expect(200);
    const missed = BookingUpdatesPage.parse((await get(`/bookings/updates?after=${seen.id}`, booking.customer.auth).expect(200)).body);
    // It looks a few seconds back (the booking's creation may come again): the app keeps each id once.
    expect(missed.items.map((u) => [u.bookingId, u.from, u.to])).toContainEqual([booking.id, 'booked', 'cancelled']);
    expect(missed.items.map((u) => u.id)).not.toContain(seen.id);
    expect(missed.nextCursor).toBeNull();
    await ended(booking.id, 'cancelled');
    const forOperator = BookingUpdatesPage.parse((await get(`/provider/bookings/updates?after=${seen.id}`, operator.auth).expect(200)).body);
    expect(forOperator.items.map((u) => u.to)).toContain('cancelled');
    const stranger = await account('customer');
    expect(code(await get(`/bookings/updates?after=${seen.id}`, stranger.auth).expect(422))).toBe('UPDATES_UNAVAILABLE');
    expect(code(await get('/bookings/updates', booking.customer.auth).expect(400))).toBe('VALIDATION_FAILED');
  });

  it('RT-07: each feed holds only what its caller may see, and pages without repeats', async () => {
    const { owner, admin, operator, book } = await business();
    const other = await business();
    const mine = await book('10:00');
    const theirs = await book('11:00');
    const elsewhere = await other.book('10:00');
    const created = await prisma.bookingStatusHistory.findFirstOrThrow({ where: { bookingId: mine.id }, orderBy: [{ at: 'asc' }, { id: 'asc' }] });
    await confirm(admin.auth, mine.id, { version: 0, memberId: operator.memberId }).expect(200);
    await confirm(admin.auth, theirs.id, { version: 0, memberId: owner.memberId }).expect(200);
    await confirm(other.admin.auth, elsewhere.id, { version: 0, memberId: other.operator.memberId }).expect(200);
    const feed = async (path: string, auth: string) => BookingUpdatesPage.parse((await get(`${path}?after=${created.id}`, auth).expect(200)).body).items;
    const bookingsIn = (items: { bookingId: string }[]) => [...new Set(items.map((u) => u.bookingId))].sort();
    expect(bookingsIn(await feed('/bookings/updates', mine.customer.auth))).toEqual([mine.id]);
    const business_ = await feed('/provider/bookings/updates', admin.auth);
    expect(bookingsIn(business_)).toEqual([mine.id, theirs.id].sort());
    expect(bookingsIn(await feed('/provider/bookings/updates', operator.auth))).toEqual([mine.id]);
    // One at a time, following each page's link: the same changes, none twice.
    const paged: string[] = [];
    let page = BookingUpdatesPage.parse((await get(`/provider/bookings/updates?after=${created.id}&limit=1`, admin.auth).expect(200)).body);
    paged.push(...page.items.map((u) => u.id));
    while (page.nextCursor) {
      page = BookingUpdatesPage.parse((await get(`/provider/bookings/updates?cursor=${page.nextCursor}&limit=1`, admin.auth).expect(200)).body);
      paged.push(...page.items.map((u) => u.id));
    }
    expect(paged).toEqual(business_.map((u) => u.id));
  });
});
