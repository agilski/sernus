import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import { ApiError, BookingChange, CustomerBooking, JobEvidence, MemberActivity, ProviderBusiness, StartTripResult } from '@sernus/contracts';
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

// Requires Postgres (migrated) and Redis from `pnpm infra:up`. Real clock: a booking is booked days ahead, then its
// start is moved to just under 2 hours from now so the trip may start. Outbox handlers are run by hand (the worker's job).

const errorOf = (body: unknown) => ApiError.parse(body).error;
const ZONE = 'Asia/Jakarta';
const PIN = { lat: -6.241, lng: 106.992 };
const HOUR = 3_600_000;

describe('On progress and work evidence (e2e, roadmap 8.2)', () => {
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

  const point = (id: string) => ({ clientPointId: id, lat: PIN.lat + 0.01, lng: PIN.lng, accuracy: 10, recordedAt: new Date().toISOString() });
  const sendPoints = (token: string, bookingId: string) => http().post(`/tracking/${bookingId}/points`).set('authorization', `Bearer ${token}`).send({ points: [point(newId())] });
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

  /** Booked, then On the way with the assigned operator. */
  const onTheWay = async (category = 'ac') => {
    const s = await bookedTrip(category);
    const { tracking } = StartTripResult.parse((await post(`/provider/jobs/${s.booking.id}/start-trip`, s.operator.auth, { version: 1, point: point('p0') }).expect(200)).body);
    return { ...s, tracking };
  };

  /** On progress: the operator started the job. */
  const onProgress = async (category = 'ac') => {
    const s = await onTheWay(category);
    await post(`/provider/jobs/${s.booking.id}/start`, s.operator.auth, { version: 2 }).expect(200);
    await runHandler('BookingStatusChanged', 'tracking.end-trip', s.booking.id);
    return s;
  };

  const addPhoto = (auth: string, bookingId: string, mediaId: string) => post(`/provider/jobs/${bookingId}/evidence/photos`, auth, { mediaId });
  const evidence = (res: request.Response) => JobEvidence.parse(res.body);

  it('LC-08: the assigned operator starts the job from On the way; tracking ends; the status history and activity log record it', async () => {
    const { owner, operator, tracking, booking } = await onTheWay();
    const change = BookingChange.parse((await post(`/provider/jobs/${booking.id}/start`, operator.auth, { version: 2 }).expect(200)).body);
    expect(change).toEqual({ id: booking.id, status: 'on_progress', version: 3, operatorMemberId: operator.memberId });
    expect(await prisma.bookingStatusHistory.findFirstOrThrow({ where: { bookingId: booking.id }, orderBy: { at: 'desc' } })).toMatchObject({ from: 'on_the_way', to: 'on_progress', actorId: operator.userId });
    await runHandler('BookingStatusChanged', 'tracking.end-trip', booking.id);
    expect(errorOf((await sendPoints(tracking.token, booking.id).expect(422)).body).code).toBe('TRACKING_ENDED');
    expect(await prisma.trackingSession.findFirstOrThrow({ where: { bookingId: booking.id } })).toMatchObject({ endedAs: 'on_progress' });
    // The activity log: the trip and the job, in the operator's log, written once even when delivered twice.
    await runHandler('BookingStatusChanged', 'providers.job-steps', booking.id);
    await runHandler('BookingStatusChanged', 'providers.job-steps', booking.id);
    const log = (await get(`/provider/team/members/${operator.memberId}/activity?filter=jobs`, owner.auth).expect(200)).body as unknown[];
    expect(log.map((l) => MemberActivity.parse(l)).filter((l) => l.bookingId === booking.id).map((l) => l.kind)).toEqual(['job_started', 'trip_started']);
  });

  it('LC-08a: only the assigned operator starts the job, only from On the way, with the version it saw', async () => {
    const { owner, admin, other, operator, booking } = await bookedTrip();
    expect(errorOf((await post(`/provider/jobs/${booking.id}/start`, operator.auth, { version: 1 }).expect(422)).body).code).toBe('INVALID_TRANSITION');
    await post(`/provider/jobs/${booking.id}/start-trip`, operator.auth, { version: 1, point: point('p0') }).expect(200);
    for (const who of [other, admin, owner]) {
      expect(errorOf((await post(`/provider/jobs/${booking.id}/start`, who.auth, { version: 2 }).expect(403)).body).code).toBe('FORBIDDEN');
    }
    expect((await post(`/provider/jobs/${booking.id}/start`, operator.auth, { version: 1 })).status).toBe(409);
    const elsewhere = await bookedTrip();
    expect((await post(`/provider/jobs/${booking.id}/start`, elsewhere.operator.auth, { version: 2 })).status).toBe(404);
  });

  it('LC-08b: the operator adds photos and a note while On progress; the team sees them; the customer only from Finished', async () => {
    const { owner, admin, other, operator, customer, booking } = await onProgress();
    const [a, b] = [await photo(operator.userId), await photo(operator.userId)];
    expect(evidence(await addPhoto(operator.auth, booking.id, a).expect(200)).photos.map((p) => p.id)).toEqual([a]);
    // A retry of the same photo adds nothing.
    expect(evidence(await addPhoto(operator.auth, booking.id, a).expect(200)).photos).toHaveLength(1);
    const two = evidence(await addPhoto(operator.auth, booking.id, b).expect(200));
    expect(two).toMatchObject({ bookingId: booking.id, photosRequired: true, editable: true, note: null });
    expect(two.photos.map((p) => p.id)).toEqual([a, b]);
    expect(two.photos[0]!.url).toBeTruthy();
    expect(evidence(await http().put(`/provider/jobs/${booking.id}/evidence/note`).set('authorization', operator.auth).send({ note: '  Cleaned both filters  ' }).expect(200)).note).toBe('Cleaned both filters');
    expect(evidence(await http().delete(`/provider/jobs/${booking.id}/evidence/photos/${a}`).set('authorization', operator.auth).expect(200)).photos.map((p) => p.id)).toEqual([b]);
    // A removed photo's file goes.
    expect(await prisma.mediaFile.findUnique({ where: { id: a } })).toBeNull();
    // The Owner and Admin see it; another operator and the customer (before Finished) don't.
    for (const who of [owner, admin]) expect(evidence(await get(`/provider/jobs/${booking.id}/evidence`, who.auth).expect(200)).photos).toHaveLength(1);
    expect((await get(`/provider/jobs/${booking.id}/evidence`, other.auth)).status).toBe(404);
    expect((await get(`/bookings/${booking.id}/evidence`, customer.auth)).status).toBe(404);
    expect((await get(`/media/${b}`, customer.auth)).status).toBe(404);
    expect((await get(`/media/${b}`, admin.auth)).status).toBe(200);
    // Same rule as the evidence route: Owner, Admins and the member on the job; not another operator.
    expect((await get(`/media/${b}`, owner.auth)).status).toBe(200);
    expect((await get(`/media/${b}`, operator.auth)).status).toBe(200);
    expect((await get(`/media/${b}`, other.auth)).status).toBe(404);
    const otherBusiness = await bookedTrip();
    expect((await get(`/media/${b}`, otherBusiness.admin.auth)).status).toBe(404);
    // Finished (9.1 adds the route): the customer sees the photos and note; nobody edits any more.
    await prisma.booking.update({ where: { id: booking.id }, data: { status: 'finished' } });
    const seen = evidence(await get(`/bookings/${booking.id}/evidence`, customer.auth).expect(200));
    expect(seen).toMatchObject({ note: 'Cleaned both filters', editable: false });
    expect(seen.photos.map((p) => p.id)).toEqual([b]);
    expect((await get(`/media/${b}`, customer.auth)).status).toBe(200);
    expect(errorOf((await addPhoto(operator.auth, booking.id, await photo(operator.userId)).expect(422)).body).code).toBe('EVIDENCE_LOCKED');
    // Another customer never sees it.
    const stranger = await account('customer');
    expect((await get(`/bookings/${booking.id}/evidence`, stranger.auth)).status).toBe(404);
    expect((await get(`/media/${b}`, stranger.auth)).status).toBe(404);
  });

  it('LC-08c: evidence only by the assigned operator while On progress; 10 photos at most; only their own work photos', async () => {
    const { admin, other, operator, booking } = await onTheWay();
    expect(errorOf((await addPhoto(operator.auth, booking.id, await photo(operator.userId)).expect(422)).body).code).toBe('EVIDENCE_LOCKED');
    await post(`/provider/jobs/${booking.id}/start`, operator.auth, { version: 2 }).expect(200);
    await runHandler('BookingStatusChanged', 'tracking.end-trip', booking.id);
    expect(errorOf((await addPhoto(admin.auth, booking.id, await photo(admin.userId)).expect(403)).body).code).toBe('FORBIDDEN');
    expect(errorOf((await addPhoto(other.auth, booking.id, await photo(other.userId)).expect(403)).body).code).toBe('FORBIDDEN');
    // Someone else's photo, a chat photo and an unknown id are all refused.
    for (const mediaId of [await photo(other.userId), await photo(operator.userId, 'chat_photo'), newId()]) {
      expect(errorOf((await addPhoto(operator.auth, booking.id, mediaId).expect(422)).body).code).toBe('INVALID_PHOTO');
    }
    for (let i = 0; i < 10; i++) await addPhoto(operator.auth, booking.id, await photo(operator.userId)).expect(200);
    expect(errorOf((await addPhoto(operator.auth, booking.id, await photo(operator.userId)).expect(422)).body).code).toBe('TOO_MANY_PHOTOS');
    expect(await prisma.jobEvidencePhoto.count({ where: { bookingId: booking.id } })).toBe(10);
    // Each photo is a line in the operator's activity log.
    await runHandler('JobEvidenceAdded', 'providers.job-evidence', booking.id);
    const log = (await get(`/provider/team/members/${operator.memberId}/activity?filter=jobs`, admin.auth).expect(200)).body as { kind: string; bookingId: string | null }[];
    expect(log.filter((l) => l.kind === 'evidence_added' && l.bookingId === booking.id)).toHaveLength(10);
  });

  it('LC-08d: Massage has no evidence photos (a note only); a photo is refused', async () => {
    const { operator, booking } = await onProgress('massage');
    // The rule is copied when the job starts (13.3): a later change to the category doesn't reach it.
    expect((await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } })).photosRequired).toBe(false);
    expect(evidence(await get(`/provider/jobs/${booking.id}/evidence`, operator.auth).expect(200))).toMatchObject({ photosRequired: false, photos: [], editable: true });
    expect(errorOf((await addPhoto(operator.auth, booking.id, await photo(operator.userId)).expect(422)).body).code).toBe('PHOTOS_OFF');
    expect(evidence(await http().put(`/provider/jobs/${booking.id}/evidence/note`).set('authorization', operator.auth).send({ note: 'Back and shoulders' }).expect(200)).note).toBe('Back and shoulders');
    expect(evidence(await http().put(`/provider/jobs/${booking.id}/evidence/note`).set('authorization', operator.auth).send({ note: '   ' }).expect(200)).note).toBeNull();
  });

  it('two photos at once on the 10th place: exactly one is kept', async () => {
    const { operator, booking } = await onProgress();
    for (let i = 0; i < 9; i++) await addPhoto(operator.auth, booking.id, await photo(operator.userId)).expect(200);
    const results = await Promise.all([await photo(operator.userId), await photo(operator.userId)].map((m) => addPhoto(operator.auth, booking.id, m)));
    expect(results.map((r) => r.status).sort((x, y) => x - y)).toEqual([200, 422]);
    expect(await prisma.jobEvidencePhoto.count({ where: { bookingId: booking.id } })).toBe(10);
  });
});
