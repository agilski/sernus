import type { INestApplication } from '@nestjs/common';
import { getQueueToken } from '@nestjs/bullmq';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import { ApiError, CustomerBooking, CustomerBookingDetail, ProviderBookingDetail, ProviderBusiness } from '@sernus/contracts';
import type { Queue } from 'bullmq';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { SweepPendingBookingsUseCase } from '../src/modules/booking/application/booking-timers.use-case.js';
import { USER_ACCOUNT_REPOSITORY, type UserAccountRepository } from '../src/modules/identity/application/ports/user-account.repository.js';
import { SessionIssuer } from '../src/modules/identity/application/session-issuer.js';
import { newId } from '../src/shared/domain/id.js';
import { addDays, localDate, utcAt } from '../src/shared/domain/zoned-time.js';
import { OutboxHandlers } from '../src/shared/infrastructure/outbox/outbox-handlers.js';
import { PrismaService } from '../src/shared/infrastructure/prisma/prisma.service.js';
import { QueueName } from '../src/shared/infrastructure/queues/queue-names.js';
import { drainSweep } from './support/sweeps.js';
import { aUser } from './builders/user.builder.js';

// Requires Postgres (migrated) and Redis from `pnpm infra:up`. Real clock: requests are days ahead.

const errorOf = (body: unknown) => ApiError.parse(body).error;
const ZONE = 'Asia/Jakarta';
const PIN = { lat: -6.241, lng: 106.992 }; // Bekasi
const HOUR = 3_600_000;

describe('Quote request (e2e, roadmap 12.1)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const http = () => request(app.getHttpServer());
  const day = (n: number) => addDays(localDate(new Date(), ZONE), n);
  const post = (path: string, auth: string, body: Record<string, unknown>) => http().post(path).set('authorization', auth).set('idempotency-key', newId()).send(body);
  const put = (path: string, auth: string, body: Record<string, unknown>) => http().put(path).set('authorization', auth).set('idempotency-key', newId()).send(body);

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

  /** A live AC business in Bekasi with a quote service (7 days' notice) and a standard one. */
  const liveBusiness = async () => {
    const owner = await account('staff');
    const { id: orgId } = ProviderBusiness.parse((await http().post('/provider/business').set('authorization', owner.auth).expect(201)).body);
    const now = new Date();
    const ac = await prisma.category.findFirstOrThrow({ where: { slug: 'ac' } });
    const bekasi = await prisma.area.findFirstOrThrow({ where: { slug: 'bekasi' } });
    await prisma.providerOrg.update({
      where: { id: orgId },
      data: { name: `Quote ${orgId.slice(-6)}`, status: 'live', submittedAt: now, approvedAt: now, categoryId: ac.id, address: 'Jl. Ahmad Yani 1, Bekasi', lat: -6.24, lng: 106.99, areas: { create: [{ areaId: bekasi.id }] } },
    });
    const quoteId = newId();
    const standardId = newId();
    await prisma.serviceListing.createMany({
      data: [
        { id: quoteId, orgId, serviceType: 'quote', title: 'New building AC setup', durationKind: 'full_day', minimumNoticeDays: 7, status: 'active', createdAt: now, updatedAt: now },
        { id: standardId, orgId, serviceType: 'standard', title: 'AC cleaning', price: 150_000, durationKind: 'hours', durationHours: 1, maxQuantity: 3, status: 'active', createdAt: now, updatedAt: now },
      ],
    });
    return { orgId, owner, quoteId, standardId };
  };

  const briefFile = async (ownerId: string) => {
    const id = newId();
    await prisma.mediaFile.create({
      data: { id, ownerId, purpose: 'brief_file', status: 'ready', contentType: 'application/pdf', size: 1000, objectKey: `media/${id}`, createdAt: new Date(), confirmedAt: new Date(), readyAt: new Date() },
    });
    return id;
  };

  const brief = (o: Record<string, unknown> = {}) => ({
    startDate: day(10),
    days: 2,
    address: { address: 'Jl. Melati 12, Bekasi', details: 'Blue gate', ...PIN },
    budget: { min: 5_000_000, max: 10_000_000 },
    notes: 'Three floors',
    answers: { units: 12 },
    ...o,
  });

  const event = async (type: string, bookingId: string) => {
    const row = await prisma.outboxEvent.findFirstOrThrow({ where: { type, payload: { path: ['bookingId'], equals: bookingId } }, orderBy: { occurredAt: 'desc' } });
    return { eventId: row.id, type: row.type, payload: row.payload, occurredAt: row.occurredAt.toISOString() };
  };

  it('QT-01/QT-23: a named or custom request waits as Quote requested with its brief, holding no time; both sides read the brief', async () => {
    const { orgId, owner, quoteId } = await liveBusiness();
    const [ana, budi] = await Promise.all([account('customer'), account('customer')]);
    const file = await briefFile(ana.userId);

    const res = await post('/quote-requests', ana.auth, { providerId: orgId, serviceId: quoteId, ...brief({ fileIds: [file] }) }).expect(201);
    const made = CustomerBooking.parse(res.body);
    const startsAt = utcAt(day(10), 0, ZONE);
    expect(made).toMatchObject({
      type: 'quote',
      status: 'quote_requested',
      service: { id: quoteId, title: 'New building AC setup' },
      total: 0,
      startsAt: startsAt.toISOString(),
      endsAt: utcAt(day(12), 0, ZONE).toISOString(),
      allDay: true,
      confirmBy: new Date(startsAt.getTime() - 6 * HOUR).toISOString(),
      brief: { custom: false, projectName: null, startDate: day(10), days: 2, budget: { min: 5_000_000, max: 10_000_000 }, questions: [{ key: 'units', type: 'number', label: { en: 'Number of units' } }], answers: { units: 12 }, fileIds: [file] },
    });
    expect(res.body).not.toHaveProperty('adminFee');
    expect(await prisma.slotHold.count({ where: { bookingId: made.id } })).toBe(0);
    expect(await prisma.mediaFile.findUniqueOrThrow({ where: { id: file } })).toMatchObject({ subjectType: 'booking', subjectId: made.id });

    const theirs = ProviderBookingDetail.parse((await http().get(`/provider/bookings/${made.id}`).set('authorization', owner.auth).expect(200)).body);
    expect(theirs).toMatchObject({ status: 'quote_requested', brief: { answers: { units: 12 }, fileIds: [file] }, confirmBy: made.confirmBy });
    const mine = CustomerBookingDetail.parse((await http().get(`/bookings/${made.id}`).set('authorization', ana.auth).expect(200)).body);
    expect(mine.brief).toEqual(made.brief);
    await http().get(`/media/${file}`).set('authorization', owner.auth).expect(200);

    const custom = CustomerBooking.parse((await post('/quote-requests', budi.auth, { providerId: orgId, projectName: 'Warehouse cooling', ...brief({ startDate: day(2), days: 1 }) }).expect(201)).body);
    expect(custom).toMatchObject({ service: { id: null, title: 'Warehouse cooling' }, brief: { custom: true, projectName: 'Warehouse cooling' } });
    const card = (await http().get('/provider/bookings?tab=new').set('authorization', owner.auth).expect(200)).body as { items: { id: string; service: { id: string | null } }[] };
    expect(card.items.find((i) => i.id === custom.id)).toMatchObject({ service: { id: null } });
  });

  it('QT-24 and the rules: notice, horizon, 6 hours, answers, files, the service, one ongoing service', async () => {
    const { orgId, quoteId, standardId } = await liveBusiness();
    const [ana, budi] = await Promise.all([account('customer'), account('customer')]);
    const code = async (auth: string, body: Record<string, unknown>, status = 422) => errorOf((await post('/quote-requests', auth, body).expect(status)).body).code;
    const named = (o: Record<string, unknown> = {}) => ({ providerId: orgId, serviceId: quoteId, ...brief(o) });

    expect(await code(ana.auth, named({ startDate: day(6) }))).toBe('QUOTE_DATE_NOT_OFFERED');
    expect(await code(ana.auth, { providerId: orgId, projectName: 'Far away', ...brief({ startDate: day(181) }) })).toBe('QUOTE_DATE_NOT_OFFERED');
    expect(await code(ana.auth, { providerId: orgId, projectName: 'Today', ...brief({ startDate: day(0) }) })).toBe('QUOTE_DATE_NOT_OFFERED');
    expect((await post('/quote-requests', ana.auth, named({ answers: { units: 0, colour: 'blue' } })).expect(422)).body.error).toMatchObject({
      code: 'BRIEF_INVALID',
      details: { problems: [{ key: 'units', problem: 'too_small' }, { key: 'colour', problem: 'unknown' }] },
    });
    expect(await code(ana.auth, named({ fileIds: [await briefFile(budi.userId)] }))).toBe('FILE_INVALID');
    expect(await code(ana.auth, { providerId: orgId, serviceId: standardId, ...brief() })).toBe('SERVICE_UNAVAILABLE');
    expect(await code(ana.auth, { providerId: orgId, serviceId: quoteId, projectName: 'Both', ...brief() }, 400)).toBe('VALIDATION_FAILED');
    expect(await prisma.booking.count({ where: { customerId: ana.userId } })).toBe(0);

    await post('/quote-requests', ana.auth, named()).expect(201);
    expect(await code(ana.auth, { providerId: orgId, projectName: 'Another', ...brief() })).toBe('ONGOING_SERVICE');
  });

  it('pausing a quote service waits until its request is answered', async () => {
    const { orgId, owner, quoteId } = await liveBusiness();
    const ana = await account('customer');
    const made = CustomerBooking.parse((await post('/quote-requests', ana.auth, { providerId: orgId, serviceId: quoteId, ...brief() }).expect(201)).body);
    const paused = await post(`/provider/services/${quoteId}/pause`, owner.auth, {}).expect(422);
    expect(errorOf(paused.body)).toMatchObject({ code: 'SERVICE_HAS_PENDING', details: { bookingIds: [made.id] } });
  });

  it('QT-25: the customer edits the brief while Quote requested; new dates move the auto-cancel; files taken out go', async () => {
    const { orgId, owner, quoteId } = await liveBusiness();
    const ana = await account('customer');
    const [f1, f2] = await Promise.all([briefFile(ana.userId), briefFile(ana.userId)]);
    const made = CustomerBooking.parse((await post('/quote-requests', ana.auth, { providerId: orgId, serviceId: quoteId, ...brief({ fileIds: [f1] }) }).expect(201)).body);

    const queue = app.get<Queue>(getQueueToken(QueueName.BookingTimers));
    const handlers = app.get(OutboxHandlers);
    try {
      await handlers.get('BookingCreated', 'booking.schedule-timers')!(await event('BookingCreated', made.id));
      const first = await queue.getJob(`auto-cancel_${made.id}`);
      expect(first!.timestamp + first!.opts.delay!).toBeCloseTo(Date.parse(made.confirmBy!), -4);

      expect(errorOf((await put(`/bookings/${made.id}/brief`, ana.auth, { version: 0, projectName: 'Mine', ...brief() }).expect(422)).body).code).toBe('PROJECT_NAME_NOT_ALLOWED');
      const edited = CustomerBooking.parse((await put(`/bookings/${made.id}/brief`, ana.auth, { version: 0, ...brief({ startDate: day(20), days: 3, fileIds: [f2], answers: { units: 14 } }) }).expect(200)).body);
      const startsAt = utcAt(day(20), 0, ZONE);
      expect(edited).toMatchObject({ startsAt: startsAt.toISOString(), endsAt: utcAt(day(23), 0, ZONE).toISOString(), brief: { days: 3, answers: { units: 14 }, fileIds: [f2] } });
      expect(await prisma.mediaFile.findUnique({ where: { id: f1 } })).toBeNull();
      expect(await prisma.quoteBrief.findUniqueOrThrow({ where: { bookingId: made.id } })).toMatchObject({ days: 3, fileIds: [f2] });

      await handlers.get('QuoteBriefEdited', 'booking.brief-timers')!(await event('QuoteBriefEdited', made.id));
      const moved = await queue.getJob(`auto-cancel_${made.id}`);
      expect(moved!.timestamp + moved!.opts.delay!).toBeCloseTo(startsAt.getTime() - 6 * HOUR, -4);

      expect(errorOf((await put(`/bookings/${made.id}/brief`, ana.auth, { version: 0, ...brief() }).expect(409)).body).code).toBe('CONFLICT');
      const other = await account('customer');
      await put(`/bookings/${made.id}/brief`, other.auth, { version: 1, ...brief() }).expect(404);

      // Declined: the brief locks.
      await post(`/provider/bookings/${made.id}/decline`, owner.auth, { version: 1, reason: 'Fully booked that month' }).expect(200);
      expect(errorOf((await put(`/bookings/${made.id}/brief`, ana.auth, { version: 2, ...brief() }).expect(422)).body).code).toBe('BRIEF_LOCKED');
      await handlers.get('BookingStatusChanged', 'booking.clear-timers')!(await event('BookingStatusChanged', made.id));
      expect(await queue.getJob(`auto-cancel_${made.id}`)).toBeFalsy();
    } finally {
      for (const job of (await queue.getDelayed()).filter((j) => j.data.bookingId === made.id)) await job.remove();
    }
  });

  it('QT-26: the customer withdraws a request with a reason; the provider can’t cancel it (decline instead)', async () => {
    const { orgId, owner, quoteId } = await liveBusiness();
    const ana = await account('customer');
    const made = CustomerBooking.parse((await post('/quote-requests', ana.auth, { providerId: orgId, serviceId: quoteId, ...brief() }).expect(201)).body);
    expect(errorOf((await post(`/provider/bookings/${made.id}/cancel`, owner.auth, { version: 0, reason: 'No' }).expect(422)).body).code).toBe('USE_DECLINE');
    await post(`/bookings/${made.id}/cancel`, ana.auth, { version: 0, reason: 'found_another_provider' }).expect(200);
    const detail = ProviderBookingDetail.parse((await http().get(`/provider/bookings/${made.id}`).set('authorization', owner.auth).expect(200)).body);
    expect(detail).toMatchObject({ status: 'cancelled', cancellation: { kind: 'by_customer', reasonCode: 'found_another_provider' } });
  });

  it('QT-05: the safety sweep cancels a request past 6 hours before its first date', async () => {
    const { orgId, quoteId } = await liveBusiness();
    const ana = await account('customer');
    const made = CustomerBooking.parse((await post('/quote-requests', ana.auth, { providerId: orgId, serviceId: quoteId, ...brief() }).expect(201)).body);
    const soon = new Date(Date.now() + 5 * HOUR);
    await prisma.booking.update({ where: { id: made.id }, data: { scheduledAt: soon, endsAt: new Date(soon.getTime() + 24 * HOUR) } });
    await drainSweep(() => app.get(SweepPendingBookingsUseCase).execute());
    expect(await prisma.booking.findUniqueOrThrow({ where: { id: made.id } })).toMatchObject({ status: 'cancelled' });
    expect(await prisma.bookingStatusHistory.findFirstOrThrow({ where: { bookingId: made.id, to: 'cancelled' } })).toMatchObject({ actorKind: 'system', reasonCode: null });
  });
});
