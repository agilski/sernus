import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import {
  ApiError,
  CustomerBooking,
  LocationUpdatedPayload,
  PostLocationPointsResult,
  ProviderBusiness,
  SocketAck,
  StartTripResult,
  TrackingStoppedPayload,
  TrackingToken,
  TrackingView,
} from '@sernus/contracts';
import type { Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { io, type Socket as ClientSocket } from 'socket.io-client';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import type { Env } from '../src/config/env.js';
import { USER_ACCOUNT_REPOSITORY, type UserAccountRepository } from '../src/modules/identity/application/ports/user-account.repository.js';
import { SessionIssuer } from '../src/modules/identity/application/session-issuer.js';
import { Trips } from '../src/modules/tracking/application/trips.js';
import { newId } from '../src/shared/domain/id.js';
import { addDays, localDate } from '../src/shared/domain/zoned-time.js';
import { OutboxHandlers } from '../src/shared/infrastructure/outbox/outbox-handlers.js';
import { PrismaService } from '../src/shared/infrastructure/prisma/prisma.service.js';
import { RedisIoAdapter } from '../src/shared/infrastructure/realtime/redis-io.adapter.js';
import { aUser } from './builders/user.builder.js';

// Requires Postgres (migrated) and Redis from `pnpm infra:up`. Real clock: a booking is booked days
// ahead, then its start is moved to just under 2 hours from now so the trip may start.

const errorOf = (body: unknown) => ApiError.parse(body).error;
const ZONE = 'Asia/Jakarta';
const PIN = { lat: -6.241, lng: 106.992 };
const HOUR = 3_600_000;

describe('On the way and tracking (e2e, roadmap 8.1)', () => {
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

  const account = async (kind: 'staff' | 'customer') => {
    const digits = String(Math.floor(Math.random() * 1e9)).padStart(9, '0');
    const user = aUser().withId(newId()).withKind(kind).withPhone(`+62817${digits}`).verified().build();
    await app.get<UserAccountRepository>(USER_ACCOUNT_REPOSITORY).save(user);
    const { accessToken } = await app.get(SessionIssuer).start(user);
    return { userId: user.id, token: accessToken, auth: `Bearer ${accessToken}` };
  };

  const member = async (orgId: string, role: 'admin' | 'operator') => {
    const who = await account('staff');
    const id = newId();
    await prisma.providerMember.create({ data: { id, orgId, userId: who.userId, role, joinedAt: new Date() } });
    return { ...who, memberId: id };
  };

  const post = (path: string, auth: string, body: Record<string, unknown>) => http().post(path).set('authorization', auth).set('idempotency-key', newId()).send(body);

  /** A live business with an Admin and two Operators, and a booking Booked with `operator`, starting in just under 2 hours. */
  const bookedTrip = async () => {
    const owner = await account('staff');
    const { id: orgId } = ProviderBusiness.parse((await http().post('/provider/business').set('authorization', owner.auth).expect(201)).body);
    const now = new Date();
    const ac = await prisma.category.findFirstOrThrow({ where: { slug: 'ac' } });
    const bekasi = await prisma.area.findFirstOrThrow({ where: { slug: 'bekasi' } });
    await prisma.providerOrg.update({
      where: { id: orgId },
      data: { name: `Trip ${orgId.slice(-6)}`, status: 'live', submittedAt: now, approvedAt: now, categoryId: ac.id, address: 'Jl. Ahmad Yani 1, Bekasi', lat: -6.24, lng: 106.99, areas: { create: [{ areaId: bekasi.id }] } },
    });
    await prisma.workingHours.deleteMany({ where: { orgId } });
    await prisma.workingHours.createMany({ data: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ orgId, weekday, opensMinute: 8 * 60, closesMinute: 17 * 60 })) });
    const serviceId = newId();
    await prisma.serviceListing.create({
      data: { id: serviceId, orgId, serviceType: 'standard', title: 'AC cleaning', price: 150_000, durationKind: 'hours', durationHours: 1, maxQuantity: 1, status: 'active', createdAt: now, updatedAt: now },
    });
    const admin = await member(orgId, 'admin');
    const operator = await member(orgId, 'operator');
    const other = await member(orgId, 'operator');
    const customer = await account('customer');
    const booking = CustomerBooking.parse(
      (await post('/bookings', customer.auth, { services: [{ serviceId }], start: at(day(3), '10:00'), address: { address: 'Jl. Melati 12, Bekasi', ...PIN } }).expect(201)).body,
    );
    await post(`/provider/bookings/${booking.id}/confirm`, admin.auth, { version: 0, memberId: operator.memberId }).expect(200);
    const startsIn = async (ms: number) => prisma.booking.update({ where: { id: booking.id }, data: { scheduledAt: new Date(Date.now() + ms), endsAt: new Date(Date.now() + ms + HOUR) } });
    await startsIn(2 * HOUR - 60_000);
    return { orgId, owner, admin, operator, other, customer, booking, startsIn };
  };

  /** About `km` north of the pin, timed `secondsAgo` before now. */
  const point = (id: string, km: number, secondsAgo = 0) => ({ clientPointId: id, lat: PIN.lat + km / 111.2, lng: PIN.lng, accuracy: 10, recordedAt: new Date(Date.now() - secondsAgo * 1000).toISOString() });
  const startTrip = (auth: string, id: string, body: Record<string, unknown>) => post(`/provider/jobs/${id}/start-trip`, auth, body);
  const sendPoints = (token: string, bookingId: string, points: unknown[]) => http().post(`/tracking/${bookingId}/points`).set('authorization', `Bearer ${token}`).send({ points });

  const connect = async (who: { token: string }) => {
    const socket = io(url, { transports: ['websocket'], forceNew: true, reconnection: false, auth: { token: who.token } });
    open.push(socket);
    await new Promise<void>((resolve, reject) => {
      socket.once('connect', () => resolve());
      socket.once('connect_error', reject);
    });
    return socket;
  };
  const next = (socket: ClientSocket, event: string) => new Promise<unknown>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`no ${event}`)), 3000);
    socket.once(event, (payload: unknown) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });

  /** The worker's reaction to the booking leaving On the way (8.2 adds the route that does it). */
  const leaveOnTheWay = async (bookingId: string, to: 'on_progress' | 'cancelled') => {
    await prisma.booking.update({ where: { id: bookingId }, data: { status: to } });
    await app.get(OutboxHandlers).get('BookingStatusChanged', 'tracking.end-trip')!({ eventId: newId(), type: 'BookingStatusChanged', payload: { bookingId, from: 'on_the_way', to }, occurredAt: new Date().toISOString() });
  };

  it('LC-07: the assigned operator starts the trip with a first point; the customer sees the marker, distance and ETA live', async () => {
    const { operator, customer, booking } = await bookedTrip();
    const socket = await connect(customer);
    expect(SocketAck.parse(await socket.timeout(3000).emitWithAck('booking.subscribe', { bookingId: booking.id }))).toEqual({ ok: true });
    const located = next(socket, 'tracking.location_updated');
    const started = StartTripResult.parse((await startTrip(operator.auth, booking.id, { version: 1, point: point('p0', 5, 5) }).expect(200)).body);
    expect(started.booking).toEqual({ id: booking.id, status: 'on_the_way', version: 2, operatorMemberId: operator.memberId });
    const live = LocationUpdatedPayload.parse(await located);
    expect(live).toMatchObject({ bookingId: booking.id, accuracy: 10 });
    expect(live.distanceMeters).toBeGreaterThan(4_900);
    expect(live.distanceMeters).toBeLessThan(5_100);
    const view = TrackingView.parse((await http().get(`/bookings/${booking.id}/tracking`).set('authorization', customer.auth).expect(200)).body);
    expect(view).toMatchObject({ status: 'active', stale: false, distanceMeters: live.distanceMeters, etaAt: live.etaAt, lastPoint: { recordedAt: live.recordedAt } });
    expect(await prisma.bookingStatusHistory.findFirstOrThrow({ where: { bookingId: booking.id }, orderBy: { at: 'desc' } })).toMatchObject({ from: 'booked', to: 'on_the_way', actorId: operator.userId });
    expect(await prisma.trackingSession.count({ where: { bookingId: booking.id, endedAt: null } })).toBe(1);
  });

  it('LC-07a/b: more than 2 hours before the start is too early; only the assigned member starts; no first point, no trip', async () => {
    const { owner, admin, operator, other, booking, startsIn } = await bookedTrip();
    for (const who of [other, admin, owner]) {
      expect(errorOf((await startTrip(who.auth, booking.id, { version: 1, point: point('p0', 5) }).expect(403)).body).code).toBe('FORBIDDEN');
    }
    expect(errorOf((await startTrip(operator.auth, booking.id, { version: 1 }).expect(400)).body).code).toBe('VALIDATION_FAILED');
    expect(errorOf((await startTrip(operator.auth, booking.id, { version: 1, point: point('p0', 5, 600) }).expect(422)).body).code).toBe('INVALID_POINT');
    await startsIn(2 * HOUR + 5 * 60_000);
    const early = errorOf((await startTrip(operator.auth, booking.id, { version: 1, point: point('p0', 5) }).expect(422)).body);
    expect(early.code).toBe('TRIP_TOO_EARLY');
    expect(new Date(String(early.details?.opensAt)).getTime()).toBeGreaterThan(Date.now());
    const stranger = await account('staff');
    await http().post('/provider/business').set('authorization', stranger.auth).expect(201);
    expect(errorOf((await startTrip(stranger.auth, booking.id, { version: 1, point: point('p0', 5) }).expect(404)).body).code).toBe('NOT_FOUND');
    expect(await prisma.trackingSession.count({ where: { bookingId: booking.id } })).toBe(0);
    expect((await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } })).status).toBe('booked');
  });

  it('LC-07c: points come in batches with the tracking token, a resent batch is stored once, and only that trip takes them', async () => {
    const { operator, customer, booking } = await bookedTrip();
    const { tracking } = StartTripResult.parse((await startTrip(operator.auth, booking.id, { version: 1, point: point('p0', 5, 30) }).expect(200)).body);
    const batch = [point('p1', 4, 20), point('p2', 3, 10)];
    expect(PostLocationPointsResult.parse((await sendPoints(tracking.token, booking.id, batch).expect(200)).body)).toEqual({ accepted: 2, duplicates: 0, rejected: 0 });
    expect(PostLocationPointsResult.parse((await sendPoints(tracking.token, booking.id, batch).expect(200)).body)).toEqual({ accepted: 0, duplicates: 2, rejected: 0 });
    expect(await prisma.trackingPoint.count({ where: { sessionId: tracking.sessionId } })).toBe(3);
    // A login token is not a tracking token, and a tracking token is not a login.
    expect(errorOf((await sendPoints(operator.token, booking.id, batch).expect(401)).body).code).toBe('UNAUTHENTICATED');
    expect(errorOf((await http().get(`/bookings/${booking.id}/tracking`).set('authorization', `Bearer ${tracking.token}`).expect(401)).body).code).toBe('UNAUTHENTICATED');
    expect(errorOf((await sendPoints(tracking.token, newId(), batch).expect(403)).body).code).toBe('FORBIDDEN');
    // A late batch with an older point never moves the marker back.
    await sendPoints(tracking.token, booking.id, [point('late', 4.5, 25)]).expect(200);
    const view = TrackingView.parse((await http().get(`/bookings/${booking.id}/tracking`).set('authorization', customer.auth).expect(200)).body);
    expect(view.lastPoint?.recordedAt).toBe(batch[1]!.recordedAt);
    expect((await prisma.trackingSession.findUniqueOrThrow({ where: { id: tracking.sessionId } })).lastPointAt?.toISOString()).toBe(batch[1]!.recordedAt);
    expect(view.distanceMeters).toBeGreaterThan(2_900);
    expect(view.distanceMeters).toBeLessThan(3_100);
  });

  it('LC-07f: the operator renews the token while On the way; others may not, and nobody else sees the trip', async () => {
    const { admin, operator, other, booking } = await bookedTrip();
    const { tracking } = StartTripResult.parse((await startTrip(operator.auth, booking.id, { version: 1, point: point('p0', 5) }).expect(200)).body);
    const renewed = TrackingToken.parse((await post(`/provider/jobs/${booking.id}/tracking-token`, operator.auth, {}).expect(200)).body);
    expect(renewed.sessionId).toBe(tracking.sessionId);
    await sendPoints(renewed.token, booking.id, [point('p1', 4)]).expect(200);
    expect(errorOf((await post(`/provider/jobs/${booking.id}/tracking-token`, other.auth, {}).expect(404)).body).code).toBe('NOT_FOUND');
    await http().get(`/provider/bookings/${booking.id}/tracking`).set('authorization', admin.auth).expect(200);
    await http().get(`/provider/bookings/${booking.id}/tracking`).set('authorization', operator.auth).expect(200);
    expect(errorOf((await http().get(`/provider/bookings/${booking.id}/tracking`).set('authorization', other.auth).expect(404)).body).code).toBe('NOT_FOUND');
    const stranger = await account('customer');
    expect(errorOf((await http().get(`/bookings/${booking.id}/tracking`).set('authorization', stranger.auth).expect(404)).body).code).toBe('NOT_FOUND');
    // Once the holder is no longer in the team, the token stops working (checked on every batch).
    await prisma.providerMember.update({ where: { id: operator.memberId }, data: { removedAt: new Date() } });
    expect(errorOf((await sendPoints(renewed.token, booking.id, [point('p2', 3)]).expect(403)).body).code).toBe('FORBIDDEN');
  });

  it('LC-07d: once the booking leaves On the way, the app is told to stop, points are refused and the trip keeps its distance', async () => {
    const { operator, customer, booking } = await bookedTrip();
    const { tracking } = StartTripResult.parse((await startTrip(operator.auth, booking.id, { version: 1, point: point('p0', 2, 60) }).expect(200)).body);
    await sendPoints(tracking.token, booking.id, [point('p1', 1, 30), point('p2', 0, 5)]).expect(200);
    const socket = await connect(operator);
    const stopped = next(socket, 'tracking.stopped');
    await leaveOnTheWay(booking.id, 'on_progress');
    expect(TrackingStoppedPayload.parse(await stopped)).toEqual({ bookingId: booking.id, status: 'on_progress' });
    expect(errorOf((await sendPoints(tracking.token, booking.id, [point('p3', 0)]).expect(422)).body).code).toBe('TRACKING_ENDED');
    expect(errorOf((await post(`/provider/jobs/${booking.id}/tracking-token`, operator.auth, {}).expect(422)).body).code).toBe('TRACKING_ENDED');
    const session = await prisma.trackingSession.findUniqueOrThrow({ where: { id: tracking.sessionId } });
    expect(session).toMatchObject({ endedAs: 'on_progress', pointCount: 3 });
    // The handler runs again (at least once delivery): the trip keeps its first end.
    await app.get(OutboxHandlers).get('BookingStatusChanged', 'tracking.end-trip')!({ eventId: newId(), type: 'BookingStatusChanged', payload: { bookingId: booking.id, from: 'on_the_way', to: 'cancelled' }, occurredAt: new Date(Date.now() + 60_000).toISOString() });
    expect(await prisma.trackingSession.findUniqueOrThrow({ where: { id: tracking.sessionId } })).toMatchObject({ endedAt: session.endedAt, endedAs: 'on_progress' });
    expect(session.travelledMeters).toBeGreaterThan(1_950);
    expect(session.travelledMeters).toBeLessThan(2_050);
    expect(TrackingView.parse((await http().get(`/bookings/${booking.id}/tracking`).set('authorization', customer.auth).expect(200)).body)).toMatchObject({ status: 'ended', etaAt: null, travelledMeters: session.travelledMeters });
  });

  it('LC-07e: no point for 2 minutes shows as stale; a gap is counted; raw points go after 30 days', async () => {
    const { operator, customer, booking } = await bookedTrip();
    const { tracking } = StartTripResult.parse((await startTrip(operator.auth, booking.id, { version: 1, point: point('p0', 5) }).expect(200)).body);
    const silentBefore = await app.get(Trips).silentTrips();
    await prisma.trackingSession.update({ where: { id: tracking.sessionId }, data: { lastReceivedAt: new Date(Date.now() - 121_000) } });
    expect(TrackingView.parse((await http().get(`/bookings/${booking.id}/tracking`).set('authorization', customer.auth).expect(200)).body).stale).toBe(true);
    expect(await app.get(Trips).silentTrips()).toBe(silentBefore + 1);
    await prisma.trackingPoint.updateMany({ where: { sessionId: tracking.sessionId }, data: { recordedAt: new Date(Date.now() - 31 * 86_400_000) } });
    expect(await app.get(Trips).deleteOldPoints()).toBeGreaterThanOrEqual(1);
    expect(await prisma.trackingPoint.count({ where: { sessionId: tracking.sessionId } })).toBe(0);
    expect(await prisma.trackingSession.count({ where: { id: tracking.sessionId } })).toBe(1);
  });

  it('two starts at once: exactly one wins and one trip opens', async () => {
    const { operator, booking } = await bookedTrip();
    const results = await Promise.all([0, 1].map(() => startTrip(operator.auth, booking.id, { version: 1, point: point('p0', 5) })));
    expect(results.map((r) => r.status).sort((a, b) => a - b)).toEqual([200, 409]);
    expect(await prisma.trackingSession.count({ where: { bookingId: booking.id } })).toBe(1);
  });
});
