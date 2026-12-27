import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import { ApiError, BookingChange, CustomerBooking, CustomerBookingDetail, OperatorJobCard, ProviderBookingDetail, ProviderBusiness, StartTripResult, TrackingView } from '@sernus/contracts';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { USER_ACCOUNT_REPOSITORY, type UserAccountRepository } from '../src/modules/identity/application/ports/user-account.repository.js';
import { SessionIssuer } from '../src/modules/identity/application/session-issuer.js';
import { Trips } from '../src/modules/tracking/application/trips.js';
import { newId } from '../src/shared/domain/id.js';
import { addDays, localDate } from '../src/shared/domain/zoned-time.js';
import { OutboxHandlers } from '../src/shared/infrastructure/outbox/outbox-handlers.js';
import { PrismaService } from '../src/shared/infrastructure/prisma/prisma.service.js';
import { aUser } from './builders/user.builder.js';

// Requires Postgres (migrated) and Redis from `pnpm infra:up`. Real clock: bookings are booked days ahead, then
// their start (and the trip's arrival) are moved so each rule's time has come. Outbox handlers are run by hand.

const errorOf = (body: unknown) => ApiError.parse(body).error;
const ZONE = 'Asia/Jakarta';
const PIN = { lat: -6.241, lng: 106.992 };
const HOUR = 3_600_000;

describe('No-shows and lateness (e2e, roadmap 8.3)', () => {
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
    return { userId: user.id, token: accessToken, auth: `Bearer ${accessToken}` };
  };

  const member = async (orgId: string, role: 'admin' | 'operator') => {
    const who = await account('staff');
    const id = newId();
    await prisma.providerMember.create({ data: { id, orgId, userId: who.userId, role, joinedAt: new Date() } });
    return { ...who, memberId: id };
  };

  const post = (path: string, auth: string, body: Record<string, unknown>) => http().post(path).set('authorization', auth).set('idempotency-key', newId()).send(body);

  /** A live business (AC unless `category`) with an Admin and two Operators, and a booking Booked with `operator`, starting in just under 2 hours. */
  const bookedTrip = async (category = 'ac') => {
    const owner = await account('staff');
    const { id: orgId } = ProviderBusiness.parse((await http().post('/provider/business').set('authorization', owner.auth).expect(201)).body);
    const now = new Date();
    const ac = await prisma.category.findFirstOrThrow({ where: { slug: category } });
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

  const get = (path: string, auth: string) => http().get(path).set('authorization', auth);

  /** A ready work_evidence photo uploaded by `ownerId` (what media's upload and processing leave behind). */
  const photo = async (ownerId: string, purpose: 'work_evidence' | 'chat_photo' = 'work_evidence') => {
    const id = newId();
    await prisma.mediaFile.create({
      data: { id, ownerId, purpose, status: 'ready', contentType: 'image/webp', size: 1000, objectKey: `media/${id}/full.webp`, createdAt: new Date(), confirmedAt: new Date(), readyAt: new Date() },
    });
    return id;
  };

  /** Runs one handler for this booking's committed events of `type` (what the worker does). */
  const runHandler = async (type: string, handler: string, bookingId: string) => {
    const fn = app.get(OutboxHandlers).get(type, handler)!;
    const rows = await prisma.outboxEvent.findMany({ where: { type, payload: { path: ['bookingId'], equals: bookingId } }, orderBy: { id: 'asc' } });
    for (const row of rows) await fn({ eventId: row.id, type: row.type, payload: row.payload, occurredAt: row.occurredAt.toISOString() });
  };

  const MIN = 60_000;
  /** About `m` metres north of the pin, timed now. */
  const near = (id: string, m: number) => ({ clientPointId: id, lat: PIN.lat + m / 111_200, lng: PIN.lng, accuracy: 10, recordedAt: new Date().toISOString() });
  const sendAt = (token: string, bookingId: string, m: number) => http().post(`/tracking/${bookingId}/points`).set('authorization', `Bearer ${token}`).send({ points: [near(newId(), m)] }).expect(200);
  const notThere = (auth: string, bookingId: string, body: Record<string, unknown>) => post(`/provider/jobs/${bookingId}/customer-not-there`, auth, body);
  const didntCome = (auth: string, bookingId: string, body: Record<string, unknown>) => post(`/bookings/${bookingId}/technician-didnt-come`, auth, body);
  const startedAgo = (bookingId: string, minutes: number) =>
    prisma.booking.update({ where: { id: bookingId }, data: { scheduledAt: new Date(Date.now() - minutes * MIN), endsAt: new Date(Date.now() - minutes * MIN + HOUR) } });

  /** On the way about 5 km out. */
  const onTheWay = async () => {
    const s = await bookedTrip();
    const { tracking } = StartTripResult.parse((await post(`/provider/jobs/${s.booking.id}/start-trip`, s.operator.auth, { version: 1, point: near('p0', 5_000) }).expect(200)).body);
    return { ...s, tracking };
  };

  it('LC-14: the operator arrives, waits 30 minutes past the start and cancels as Customer not there, with a photo both sides see', async () => {
    const { admin, operator, other, customer, booking, tracking } = await onTheWay();
    const shot = await photo(operator.userId);
    // Not at the address yet.
    expect(errorOf((await notThere(operator.auth, booking.id, { version: 2, mediaId: shot }).expect(422)).body).code).toBe('NOT_ARRIVED');
    // A vague point at the address doesn't count.
    await http().post(`/tracking/${booking.id}/points`).set('authorization', `Bearer ${tracking.token}`).send({ points: [{ ...near(newId(), 20), accuracy: 500 }] }).expect(200);
    expect(errorOf((await notThere(operator.auth, booking.id, { version: 2, mediaId: shot }).expect(422)).body).code).toBe('NOT_ARRIVED');
    await sendAt(tracking.token, booking.id, 40);
    const view = TrackingView.parse((await get(`/provider/bookings/${booking.id}/tracking`, operator.auth).expect(200)).body);
    expect(view.arrivedAt).not.toBeNull();
    // The start is still ahead: the wait counts from the start.
    const early = errorOf((await notThere(operator.auth, booking.id, { version: 2, mediaId: shot }).expect(422)).body);
    expect(early.code).toBe('NO_SHOW_TOO_EARLY');
    expect(early.details?.opensAt).toBe(view.customerNotThereFrom);
    // Only the member on the job.
    for (const who of [other, admin]) expect(errorOf((await notThere(who.auth, booking.id, { version: 2, mediaId: shot }).expect(403)).body).code).toBe('FORBIDDEN');
    await startedAgo(booking.id, 31);
    await prisma.trackingSession.updateMany({ where: { bookingId: booking.id }, data: { arrivedAt: new Date(Date.now() - 45 * MIN) } });
    expect(errorOf((await notThere(operator.auth, booking.id, { version: 2, mediaId: newId() }).expect(422)).body).code).toBe('INVALID_PHOTO');
    // A photo uploaded before arriving can't be used.
    const old = await photo(operator.userId);
    await prisma.mediaFile.update({ where: { id: old }, data: { createdAt: new Date(Date.now() - 50 * MIN) } });
    expect(errorOf((await notThere(operator.auth, booking.id, { version: 2, mediaId: old }).expect(422)).body).code).toBe('INVALID_PHOTO');
    const change = BookingChange.parse((await notThere(operator.auth, booking.id, { version: 2, mediaId: shot }).expect(200)).body);
    expect(change).toMatchObject({ status: 'cancelled', version: 3 });
    expect(await prisma.bookingStatusHistory.findFirstOrThrow({ where: { bookingId: booking.id }, orderBy: { at: 'desc' } })).toMatchObject({ from: 'on_the_way', to: 'cancelled', actorId: operator.userId, reasonCode: 'customer_not_there' });
    expect(await prisma.mediaFile.findUniqueOrThrow({ where: { id: shot } })).toMatchObject({ subjectType: 'booking_no_show', subjectId: booking.id });
    // The trip ends; the customer sees why; the operator's Done list says so.
    await runHandler('BookingStatusChanged', 'tracking.end-trip', booking.id);
    expect(await prisma.trackingSession.findFirstOrThrow({ where: { bookingId: booking.id } })).toMatchObject({ endedAs: 'cancelled' });
    expect(CustomerBookingDetail.parse((await get(`/bookings/${booking.id}`, customer.auth).expect(200)).body).cancellation).toMatchObject({ kind: 'customer_not_there', reasonCode: null, photoMediaId: shot });
    expect(ProviderBookingDetail.parse((await get(`/provider/bookings/${booking.id}`, admin.auth).expect(200)).body).cancellation).toMatchObject({ kind: 'customer_not_there', photoMediaId: shot });
    const done = (await get('/provider/jobs?tab=done', operator.auth).expect(200)).body as unknown[];
    expect(done.map((j) => OperatorJobCard.parse(j)).find((j) => j.id === booking.id)?.ending).toBe('customer_not_there');
    // The photo: the business's Owner and Admins, the member on the job and the booking's customer; not another operator or customer.
    expect((await get(`/media/${shot}`, admin.auth)).status).toBe(200);
    expect((await get(`/media/${shot}`, operator.auth)).status).toBe(200);
    expect((await get(`/media/${shot}`, customer.auth)).status).toBe(200);
    expect((await get(`/media/${shot}`, other.auth)).status).toBe(404);
    expect((await get(`/media/${shot}`, (await account('customer')).auth)).status).toBe(404);
  });

  it("LC-15: the customer reports Technician didn't come from 1 hour after the start while nobody is On the way", async () => {
    const { operator, customer, booking } = await bookedTrip();
    await startedAgo(booking.id, 59);
    const early = errorOf((await didntCome(customer.auth, booking.id, { version: 1 }).expect(422)).body);
    expect(early.code).toBe('NO_SHOW_TOO_EARLY');
    expect(new Date(String(early.details?.opensAt)).getTime()).toBeGreaterThan(Date.now());
    await startedAgo(booking.id, 61);
    const stranger = await account('customer');
    expect((await didntCome(stranger.auth, booking.id, { version: 1 })).status).toBe(404);
    expect((await didntCome(operator.auth, booking.id, { version: 1 })).status).toBe(403);
    expect(BookingChange.parse((await didntCome(customer.auth, booking.id, { version: 1 }).expect(200)).body)).toMatchObject({ status: 'cancelled', version: 2 });
    const detail = CustomerBookingDetail.parse((await get(`/bookings/${booking.id}`, customer.auth).expect(200)).body);
    expect(detail.cancellation).toMatchObject({ kind: 'technician_didnt_come', by: { kind: 'customer' } });
    const [event] = await prisma.outboxEvent.findMany({ where: { type: 'BookingStatusChanged', payload: { path: ['bookingId'], equals: booking.id } }, orderBy: { id: 'desc' }, take: 1 });
    expect(event!.payload).toMatchObject({ to: 'cancelled', cancellation: 'technician_didnt_come' });
  });

  it("LC-15a: Technician didn't come is not there once the trip started", async () => {
    const { customer, booking } = await onTheWay();
    await startedAgo(booking.id, 90);
    expect(errorOf((await didntCome(customer.auth, booking.id, { version: 2 }).expect(422)).body).code).toBe('INVALID_TRANSITION');
  });

  it('LC-16: still On the way 30 minutes past its late time: Running late once, with an event for the provider', async () => {
    const { customer, booking } = await onTheWay();
    const view = TrackingView.parse((await get(`/bookings/${booking.id}/tracking`, customer.auth).expect(200)).body);
    // The start is about 2 hours ahead: late from 30 minutes past the start.
    expect(new Date(view.lateAt).getTime()).toBeGreaterThan(Date.now() + 2 * HOUR);
    expect(view.runningLate).toBe(false);
    await prisma.trackingSession.updateMany({ where: { bookingId: booking.id }, data: { lateAt: new Date(Date.now() - 1000) } });
    expect(TrackingView.parse((await get(`/bookings/${booking.id}/tracking`, customer.auth).expect(200)).body).runningLate).toBe(true);
    // Two sweeps at once (two workers): still flagged once.
    await Promise.all([app.get(Trips).flagLate(), app.get(Trips).flagLate()]);
    await app.get(Trips).flagLate();
    const session = await prisma.trackingSession.findFirstOrThrow({ where: { bookingId: booking.id } });
    expect(session.lateNotifiedAt).not.toBeNull();
    const events = await prisma.outboxEvent.findMany({ where: { type: 'TripRunningLate', payload: { path: ['bookingId'], equals: booking.id } } });
    expect(events).toHaveLength(1);
    expect(events[0]!.payload).toMatchObject({ bookingId: booking.id, sessionId: session.id, lateAt: session.lateAt.toISOString() });
  });

  it('LC-16a: a technician who has arrived and waits at the address is not running late', async () => {
    const { customer, booking, tracking } = await onTheWay();
    await sendAt(tracking.token, booking.id, 40);
    await prisma.trackingSession.updateMany({ where: { bookingId: booking.id }, data: { lateAt: new Date(Date.now() - 1000) } });
    expect(TrackingView.parse((await get(`/bookings/${booking.id}/tracking`, customer.auth).expect(200)).body).runningLate).toBe(false);
    await app.get(Trips).flagLate();
    expect((await prisma.trackingSession.findFirstOrThrow({ where: { bookingId: booking.id } })).lateNotifiedAt).toBeNull();
    expect(await prisma.outboxEvent.count({ where: { type: 'TripRunningLate', payload: { path: ['bookingId'], equals: booking.id } } })).toBe(0);
  });
});
