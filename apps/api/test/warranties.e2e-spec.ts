import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import { ApiError, CustomerBooking, InvoiceView, ProviderBusiness, ProviderWarranty, PublicProviderProfile, StartTripResult, warrantyEndsOn } from '@sernus/contracts';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { WARRANTY_REPOSITORY, type WarrantyRepository } from '../src/modules/catalog/application/ports/warranty.repository.js';
import { USER_ACCOUNT_REPOSITORY, type UserAccountRepository } from '../src/modules/identity/application/ports/user-account.repository.js';
import { SessionIssuer } from '../src/modules/identity/application/session-issuer.js';
import { newId } from '../src/shared/domain/id.js';
import { OutboxHandlers } from '../src/shared/infrastructure/outbox/outbox-handlers.js';
import { addDays, localDate } from '../src/shared/domain/zoned-time.js';
import { PrismaService } from '../src/shared/infrastructure/prisma/prisma.service.js';
import { aUser } from './builders/user.builder.js';

// Requires Postgres (migrated) and Redis from `pnpm infra:up`. Real clock: a booking is booked days
// ahead, then its start is moved to just under 2 hours from now so the trip may start.

const errorOf = (body: unknown) => ApiError.parse(body).error;
const ZONE = 'Asia/Jakarta';
const PIN = { lat: -6.241, lng: 106.992 };
const HOUR = 3_600_000;

describe('Provider warranties (e2e, roadmap 11.2)', () => {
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

  const member = async (orgId: string, role: 'admin' | 'operator') => {
    const who = await account('staff');
    const id = newId();
    await prisma.providerMember.create({ data: { id, orgId, userId: who.userId, role, joinedAt: new Date() } });
    return { ...who, memberId: id };
  };

  const post = (path: string, auth: string, body: Record<string, unknown>) => http().post(path).set('authorization', auth).set('idempotency-key', newId()).send(body);
  const put = (path: string, auth: string, body: Record<string, unknown>) => http().put(path).set('authorization', auth).send(body);
  const get = (path: string, auth?: string) => (auth ? http().get(path).set('authorization', auth) : http().get(path));

  const listing = async (orgId: string, title: string, status: 'active' | 'paused' = 'active') => {
    const id = newId();
    const now = new Date();
    await prisma.serviceListing.create({
      data: { id, orgId, serviceType: 'standard', title, price: 150_000, durationKind: 'hours', durationHours: 1, maxQuantity: 1, status, createdAt: now, updatedAt: now },
    });
    return id;
  };

  /** A live AC business with an Admin, an Operator and a service. */
  const business = async () => {
    const owner = await account('staff');
    const { id: orgId } = ProviderBusiness.parse((await http().post('/provider/business').set('authorization', owner.auth).expect(201)).body);
    const now = new Date();
    const ac = await prisma.category.findFirstOrThrow({ where: { slug: 'ac' } });
    const bekasi = await prisma.area.findFirstOrThrow({ where: { slug: 'bekasi' } });
    await prisma.providerOrg.update({
      where: { id: orgId },
      data: { name: `Warranty ${orgId.slice(-6)}`, status: 'live', submittedAt: now, approvedAt: now, categoryId: ac.id, address: 'Jl. Ahmad Yani 1, Bekasi', lat: -6.24, lng: 106.99, areas: { create: [{ areaId: bekasi.id }] } },
    });
    await prisma.workingHours.deleteMany({ where: { orgId } });
    await prisma.workingHours.createMany({ data: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ orgId, weekday, opensMinute: 8 * 60, closesMinute: 17 * 60 })) });
    const serviceId = await listing(orgId, 'AC cleaning');
    const admin = await member(orgId, 'admin');
    const operator = await member(orgId, 'operator');
    return { orgId, owner, admin, operator, serviceId };
  };

  const freon = (serviceIds: string[]) => ({ title: '1-year freon warranty', covered: 'Freon leaks after a refill', length: { value: 1, unit: 'years' }, serviceIds });
  const add = (auth: string, body: Record<string, unknown>) => post('/provider/warranties', auth, body);

  it('Settings → Warranty: the Owner and Admins change them, every member reads them', async () => {
    const s = await business();
    const added = ProviderWarranty.parse((await add(s.owner.auth, freon([s.serviceId])).expect(201)).body);
    expect(added).toMatchObject({ title: '1-year freon warranty', services: [{ id: s.serviceId, title: 'AC cleaning' }], version: 1 });

    expect(errorOf((await add(s.operator.auth, freon([s.serviceId])).expect(403)).body).code).toBe('FORBIDDEN');
    expect((await get('/provider/warranties', s.operator.auth).expect(200)).body).toEqual([added]);
    await add(s.owner.auth, { ...freon([s.serviceId]), notCovered: 'Damage' }).expect(400);
    await add(s.owner.auth, { ...freon([s.serviceId]), length: { value: 11, unit: 'years' } }).expect(400);

    const edited = ProviderWarranty.parse((await put(`/provider/warranties/${added.id}`, s.admin.auth, { ...freon([s.serviceId]), title: 'Freon warranty', version: 1 }).expect(200)).body);
    expect(edited).toMatchObject({ title: 'Freon warranty', version: 2 });
    expect(errorOf((await put(`/provider/warranties/${added.id}`, s.admin.auth, { ...freon([s.serviceId]), version: 1 }).expect(409)).body).code).toBe('CONFLICT');

    await http().delete(`/provider/warranties/${added.id}`).set('authorization', s.operator.auth).expect(403);
    await http().delete(`/provider/warranties/${added.id}`).set('authorization', s.admin.auth).expect(204);
    await http().delete(`/provider/warranties/${added.id}`).set('authorization', s.admin.auth).expect(404);
    expect((await get('/provider/warranties', s.owner.auth).expect(200)).body).toEqual([]);
  });

  it('covers only the business’s own services; another business never sees or changes it', async () => {
    const s = await business();
    const other = await business();
    const res = await add(s.owner.auth, freon([s.serviceId, other.serviceId])).expect(422);
    expect(errorOf(res.body)).toMatchObject({ code: 'WARRANTY_SERVICE_UNKNOWN', details: { serviceIds: [other.serviceId] } });
    const mine = ProviderWarranty.parse((await add(s.owner.auth, freon([s.serviceId])).expect(201)).body);
    expect((await get('/provider/warranties', other.owner.auth).expect(200)).body).toEqual([]);
    await put(`/provider/warranties/${mine.id}`, other.owner.auth, { ...freon([other.serviceId]), version: 1 }).expect(404);
    await http().delete(`/provider/warranties/${mine.id}`).set('authorization', other.owner.auth).expect(404);
  });

  it('at most 20 per business, even when added at the same moment', async () => {
    const s = await business();
    const now = new Date();
    for (let i = 0; i < 19; i++) {
      const id = newId();
      await prisma.warranty.create({ data: { id, orgId: s.orgId, title: `W${i}`, covered: 'c', lengthValue: 1, lengthUnit: 'years', version: 1, createdAt: now, updatedAt: now } });
    }
    const results = await Promise.all(Array.from({ length: 10 }, () => add(s.owner.auth, freon([s.serviceId]))));
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(new Set(results.filter((r) => r.status !== 201).map((r) => `${r.status} ${errorOf(r.body).code}`))).toEqual(new Set(['422 TOO_MANY_WARRANTIES']));
    expect(await prisma.warranty.count({ where: { orgId: s.orgId } })).toBe(20);
  });

  it('the profile shows warranties with their active services; one covering only paused or deleted services is left out', async () => {
    const s = await business();
    const paused = await listing(s.orgId, 'AC repair', 'paused');
    const gone = await listing(s.orgId, 'Old service');
    const both = ProviderWarranty.parse((await add(s.owner.auth, freon([s.serviceId, paused])).expect(201)).body);
    await add(s.owner.auth, { ...freon([paused, gone]), title: 'Repair warranty' }).expect(201);
    await prisma.serviceListing.update({ where: { id: gone }, data: { deletedAt: new Date() } });

    const profile = PublicProviderProfile.parse((await get(`/providers/${s.orgId}`).expect(200)).body);
    expect(profile.warranties).toEqual([{ id: both.id, title: '1-year freon warranty', covered: 'Freon leaks after a refill', length: { value: 1, unit: 'years' }, services: [{ id: s.serviceId, title: 'AC cleaning' }] }]);
    const team = ProviderWarranty.array().parse((await get('/provider/warranties', s.owner.auth).expect(200)).body);
    expect(team.map((w) => w.services.map((x) => x.title))).toEqual([['AC cleaning', 'AC repair'], ['AC repair']]);
  });

  it('the sent invoice keeps a copy of the warranties covering the booked service, ending the length after the job finished', async () => {
    const s = await business();
    const install = await listing(s.orgId, 'AC installation');
    await add(s.owner.auth, freon([s.serviceId])).expect(201);
    const guarantee = ProviderWarranty.parse(
      (await add(s.owner.auth, { title: '30-day service guarantee', covered: 'The same fault again', length: { value: 30, unit: 'days' }, serviceIds: [s.serviceId, install] }).expect(201)).body,
    );
    await add(s.owner.auth, { ...freon([install]), title: 'Install warranty' }).expect(201);

    const customer = await account('customer');
    const booking = CustomerBooking.parse(
      (await post('/bookings', customer.auth, { services: [{ serviceId: s.serviceId }], start: at(day(3), '10:00'), address: { address: 'Jl. Melati 12, Bekasi', ...PIN } }).expect(201)).body,
    );
    await post(`/provider/bookings/${booking.id}/confirm`, s.admin.auth, { version: 0, memberId: s.operator.memberId }).expect(200);
    await prisma.booking.update({ where: { id: booking.id }, data: { scheduledAt: new Date(Date.now() + 2 * HOUR - 60_000), endsAt: new Date(Date.now() + 3 * HOUR) } });
    StartTripResult.parse(
      (await post(`/provider/jobs/${booking.id}/start-trip`, s.operator.auth, { version: 1, point: { clientPointId: 'p0', lat: PIN.lat, lng: PIN.lng, accuracy: 10, recordedAt: new Date().toISOString() } }).expect(200)).body,
    );
    await post(`/provider/jobs/${booking.id}/start`, s.operator.auth, { version: 2 }).expect(200);
    // What the worker does after the job starts: the trip ends.
    const endTrip = app.get(OutboxHandlers).get('BookingStatusChanged', 'tracking.end-trip')!;
    for (const row of await prisma.outboxEvent.findMany({ where: { type: 'BookingStatusChanged', payload: { path: ['bookingId'], equals: booking.id } }, orderBy: { id: 'asc' } })) {
      await endTrip({ eventId: row.id, type: row.type, payload: row.payload, occurredAt: row.occurredAt.toISOString() });
    }
    const mediaId = newId();
    const now = new Date();
    await prisma.mediaFile.create({
      data: { id: mediaId, ownerId: s.operator.userId, purpose: 'work_evidence', status: 'ready', contentType: 'image/webp', size: 1000, objectKey: `media/${mediaId}/full.webp`, createdAt: now, confirmedAt: now, readyAt: now },
    });
    await post(`/provider/jobs/${booking.id}/evidence/photos`, s.operator.auth, { mediaId }).expect(200);

    const before = localDate(new Date(), ZONE);
    await post(`/provider/jobs/${booking.id}/finish`, s.operator.auth, { version: 3 }).expect(200);
    const after = localDate(new Date(), ZONE);
    const row = await prisma.invoice.findUniqueOrThrow({ where: { bookingId: booking.id } });
    const finishedOn = row.finishedOn!.toISOString().slice(0, 10);
    expect([before, after]).toContain(finishedOn);
    expect(row.bookedServices).toEqual([{ listingId: s.serviceId, title: 'AC cleaning' }]);

    // Never on the draft.
    expect(InvoiceView.parse((await get(`/provider/bookings/${booking.id}/invoice`, s.admin.auth).expect(200)).body).warranties).toEqual([]);

    const sent = InvoiceView.parse((await post(`/provider/bookings/${booking.id}/invoice/send`, s.admin.auth, { version: 0 }).expect(200)).body);
    const kept = [
      { title: '1-year freon warranty', covered: 'Freon leaks after a refill', length: { value: 1, unit: 'years' }, serviceTitle: 'AC cleaning', endsOn: warrantyEndsOn(finishedOn, { value: 1, unit: 'years' }) },
      { title: '30-day service guarantee', covered: 'The same fault again', length: { value: 30, unit: 'days' }, serviceTitle: 'AC cleaning', endsOn: warrantyEndsOn(finishedOn, { value: 30, unit: 'days' }) },
    ];
    expect(sent.warranties).toEqual(kept);

    // Edits and deletes later never change the sent invoice.
    await put(`/provider/warranties/${guarantee.id}`, s.owner.auth, { title: 'Changed', covered: 'Changed', length: { value: 7, unit: 'days' }, serviceIds: [s.serviceId], version: 1 }).expect(200);
    for (const w of ProviderWarranty.array().parse((await get('/provider/warranties', s.owner.auth).expect(200)).body).filter((x) => x.title !== 'Changed')) {
      await http().delete(`/provider/warranties/${w.id}`).set('authorization', s.owner.auth).expect(204);
    }
    expect(InvoiceView.parse((await get(`/bookings/${booking.id}/invoice`, customer.auth).expect(200)).body).warranties).toEqual(kept);
    expect(InvoiceView.parse((await get(`/provider/bookings/${booking.id}/invoice`, s.operator.auth).expect(200)).body).warranties).toEqual(kept);
  });

  it('repository: a stale edit saves nothing; removing another business’s warranty removes nothing', async () => {
    const s = await business();
    const other = await business();
    const added = ProviderWarranty.parse((await add(s.owner.auth, freon([s.serviceId])).expect(201)).body);
    const repo = app.get<WarrantyRepository>(WARRANTY_REPOSITORY);
    const loaded = (await repo.get(s.orgId, added.id))!;
    loaded.edit({ input: { ...freon([s.serviceId]), title: 'Stale', length: { value: 1, unit: 'years' } }, seenVersion: 1, ownServiceIds: new Set([s.serviceId]), now: new Date() });
    await put(`/provider/warranties/${added.id}`, s.owner.auth, { ...freon([s.serviceId]), title: 'Fresh', version: 1 }).expect(200);
    expect(await repo.save(loaded, 1)).toBe(false);
    expect(await repo.remove(other.orgId, added.id)).toBe(false);
    expect((await repo.get(s.orgId, added.id))!.snapshot()).toMatchObject({ title: 'Fresh', version: 2 });
  });
});
