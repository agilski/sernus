import type { INestApplication } from '@nestjs/common';
import { getQueueToken } from '@nestjs/bullmq';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import { ApiError, CustomerBooking, CustomerBookingDetail, ProviderBookingDetail, ProviderBusiness, QuoteTermsOptions, SentQuote, depositAmount } from '@sernus/contracts';
import type { Queue } from 'bullmq';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { ExpireQuoteUseCase } from '../src/modules/booking/application/booking-timers.use-case.js';
import { USER_ACCOUNT_REPOSITORY, type UserAccountRepository } from '../src/modules/identity/application/ports/user-account.repository.js';
import { SessionIssuer } from '../src/modules/identity/application/session-issuer.js';
import { newId } from '../src/shared/domain/id.js';
import { addDays, localDate, utcAt } from '../src/shared/domain/zoned-time.js';
import { OutboxHandlers } from '../src/shared/infrastructure/outbox/outbox-handlers.js';
import { PrismaService } from '../src/shared/infrastructure/prisma/prisma.service.js';
import { HousekeepingTasks } from '../src/shared/infrastructure/housekeeping/housekeeping-tasks.js';
import { QueueName } from '../src/shared/infrastructure/queues/queue-names.js';
import { aUser } from './builders/user.builder.js';

// Requires Postgres (migrated) and Redis from `pnpm infra:up`. Real clock: quotes are days ahead.

const errorOf = (body: unknown) => ApiError.parse(body).error;
const ZONE = 'Asia/Jakarta';
const PIN = { lat: -6.241, lng: 106.992 }; // Bekasi
const HOUR = 3_600_000;

describe('Quotes and terms (e2e, roadmap 12.2)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const http = () => request(app.getHttpServer());
  const day = (n: number) => addDays(localDate(new Date(), ZONE), n);
  const post = (path: string, auth: string, body: Record<string, unknown>) => http().post(path).set('authorization', auth).set('idempotency-key', newId()).send(body);
  const put = (path: string, auth: string, body: Record<string, unknown>) => http().put(path).set('authorization', auth).set('idempotency-key', newId()).send(body);
  const get = (path: string, auth: string) => http().get(path).set('authorization', auth);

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

  /** A live AC business with a quote service, its owner, an operator, and a customer's request starting in 10 days (2 days). */
  const requested = async () => {
    const owner = await account('staff');
    const { id: orgId } = ProviderBusiness.parse((await http().post('/provider/business').set('authorization', owner.auth).expect(201)).body);
    const now = new Date();
    const ac = await prisma.category.findFirstOrThrow({ where: { slug: 'ac' } });
    const bekasi = await prisma.area.findFirstOrThrow({ where: { slug: 'bekasi' } });
    await prisma.providerOrg.update({
      where: { id: orgId },
      data: { name: `Quotes ${orgId.slice(-6)}`, status: 'live', submittedAt: now, approvedAt: now, categoryId: ac.id, address: 'Jl. Ahmad Yani 1, Bekasi', lat: -6.24, lng: 106.99, areas: { create: [{ areaId: bekasi.id }] } },
    });
    const serviceId = newId();
    await prisma.serviceListing.create({
      data: { id: serviceId, orgId, serviceType: 'quote', title: 'New building AC setup', durationKind: 'full_day', minimumNoticeDays: 2, status: 'active', createdAt: now, updatedAt: now },
    });
    const operator = await account('staff');
    await prisma.providerMember.create({ data: { id: newId(), orgId, userId: operator.userId, role: 'operator', joinedAt: now } });
    const customer = await account('customer');
    const made = CustomerBooking.parse(
      (
        await post('/quote-requests', customer.auth, {
          providerId: orgId,
          serviceId,
          startDate: day(10),
          days: 2,
          address: { address: 'Jl. Melati 12, Bekasi', ...PIN },
          answers: { units: 12 },
        }).expect(201)
      ).body,
    );
    return { orgId, owner, operator, customer, bookingId: made.id };
  };

  const expiresIn = (hours: number) => new Date(Date.now() + hours * HOUR).toISOString();
  const quote = (o: Record<string, unknown> = {}) => ({
    version: 0,
    lines: [
      { description: 'Install split units', qty: 12, unitPrice: 750_000 },
      { description: 'Piping', qty: 1, unitPrice: 5_000 },
    ],
    schedule: [
      { date: day(12), start: '08:00', end: '17:00' },
      { date: day(11), start: '09:00', end: '15:00' },
    ],
    deposit: { percent: 30 },
    terms: { template: 'standard', body: 'Full refund until 7 days before the first day.' },
    expiresAt: expiresIn(72),
    ...o,
  });

  const event = async (type: string, bookingId: string) => {
    const row = await prisma.outboxEvent.findFirstOrThrow({ where: { type, payload: { path: ['bookingId'], equals: bookingId } }, orderBy: { occurredAt: 'desc' } });
    return { eventId: row.id, type: row.type, payload: row.payload, occurredAt: row.occurredAt.toISOString() };
  };

  it('QT-04/QT-07: the Owner sends a quote, then revises it; its own days and times replace the request’s; both sides read the latest; the customer is told', async () => {
    const { owner, customer, bookingId } = await requested();
    const sent = SentQuote.parse((await post(`/provider/bookings/${bookingId}/quote`, owner.auth, quote()).expect(200)).body);
    const subtotal = 9_005_000;
    expect(sent).toMatchObject({ id: bookingId, status: 'quote_sent', version: 1, busyDates: [] });
    expect(sent.quote).toMatchObject({
      revision: 1,
      subtotal,
      schedule: [
        { date: day(11), start: '09:00', end: '15:00' },
        { date: day(12), start: '08:00', end: '17:00' },
      ],
      terms: { template: 'standard', body: 'Full refund until 7 days before the first day.' },
    });
    expect(sent.quote.deposit).toEqual({ percent: 30, amount: depositAmount(sent.quote.total, 30) });

    const row = await prisma.booking.findUniqueOrThrow({ where: { id: bookingId } });
    expect(row).toMatchObject({ status: 'quote_sent', allDay: false, quantity: 1 });
    expect(row.scheduledAt.toISOString()).toBe(utcAt(day(11), 9 * 60, ZONE).toISOString());
    expect(row.endsAt.toISOString()).toBe(utcAt(day(12), 17 * 60, ZONE).toISOString());
    expect(Number(row.total)).toBe(sent.quote.total);

    const mine = CustomerBookingDetail.parse((await get(`/bookings/${bookingId}`, customer.auth).expect(200)).body);
    expect(mine).toMatchObject({ status: 'quote_sent', quote: { revision: 1, subtotal } });
    const theirs = ProviderBookingDetail.parse((await get(`/provider/bookings/${bookingId}`, owner.auth).expect(200)).body);
    expect(theirs.quote).toEqual(mine.quote);
    expect(QuoteTermsOptions.parse((await get('/provider/quote-terms', owner.auth).expect(200)).body).saved).toBeNull();

    // A revision: new lines, its own expiry; the customer sees only the latest. A stale version loses.
    const until = expiresIn(48);
    const revised = SentQuote.parse((await post(`/provider/bookings/${bookingId}/quote`, owner.auth, quote({ version: 1, deposit: null, lines: [{ description: 'All in', qty: 1, unitPrice: 8_000_000 }], expiresAt: until })).expect(200)).body);
    expect(revised).toMatchObject({ status: 'quote_sent', version: 2, quote: { revision: 2, subtotal: 8_000_000, deposit: null, expiresAt: until } });
    expect((await get(`/bookings/${bookingId}`, customer.auth).expect(200)).body.quote).toMatchObject({ revision: 2 });
    expect(await prisma.quote.count({ where: { bookingId } })).toBe(2);
    expect(errorOf((await post(`/provider/bookings/${bookingId}/quote`, owner.auth, quote({ version: 1 })).expect(409)).body).code).toBe('CONFLICT');

    // The customer's lines: received, then updated.
    const handlers = app.get(OutboxHandlers);
    for (const row of await prisma.outboxEvent.findMany({ where: { type: 'QuoteSent', payload: { path: ['bookingId'], equals: bookingId } }, orderBy: { occurredAt: 'asc' } })) {
      await handlers.get('QuoteSent', 'notifications.notify')!({ eventId: row.id, type: row.type, payload: row.payload, occurredAt: row.occurredAt.toISOString() });
    }
    const lines = await prisma.notification.findMany({ where: { linkId: bookingId, recipientKey: `u:${customer.userId}` }, orderBy: { createdAt: 'asc' } });
    expect(lines.map((l) => l.type)).toEqual(['quote_received', 'quote_revised']);
  });

  it('QT-05 and the rules: only the Owner or an Admin; terms required; the schedule, the expiry and the amounts; days nobody is free come back as a warning', async () => {
    const { orgId, owner, operator, bookingId } = await requested();
    const code = async (body: Record<string, unknown>, auth = owner.auth, status = 422) => errorOf((await post(`/provider/bookings/${bookingId}/quote`, auth, body).expect(status)).body);

    expect((await code(quote(), operator.auth, 403)).code).toBe('FORBIDDEN');
    expect((await code(quote({ schedule: [{ date: day(181), start: '08:00', end: '17:00' }] }))).code).toBe('QUOTE_SCHEDULE_INVALID');
    expect((await code(quote({ schedule: [{ date: day(0), start: '08:00', end: '17:00' }] }))).code).toBe('QUOTE_SCHEDULE_INVALID');
    const latest = new Date(utcAt(day(11), 0, ZONE).getTime() - 6 * HOUR).toISOString();
    expect(await code(quote({ expiresAt: new Date(Date.parse(latest) + 60_000).toISOString() }))).toMatchObject({ code: 'QUOTE_EXPIRY_INVALID', details: { latest } });
    expect((await code(quote({ expiresAt: new Date(Date.now() - 60_000).toISOString() }))).code).toBe('QUOTE_EXPIRY_INVALID');
    expect((await code(quote({ lines: [{ description: 'Free', qty: 1, unitPrice: 0 }] }))).code).toBe('QUOTE_EMPTY');
    expect((await code(quote({ lines: Array.from({ length: 11 }, () => ({ description: 'Big', qty: 999, unitPrice: 100_000_000 })) }))).code).toBe('QUOTE_TOO_LARGE');
    expect((await code(quote({ deposit: { percent: 25 } }), owner.auth, 400)).code).toBe('VALIDATION_FAILED');
    expect((await code(quote({ terms: { template: 'standard', body: '  ' } }), owner.auth, 400)).code).toBe('VALIDATION_FAILED');
    expect(await prisma.booking.findUniqueOrThrow({ where: { id: bookingId } })).toMatchObject({ status: 'quote_requested', version: 0 });

    // Nobody takes jobs: every day is busy, and the quote still goes.
    await prisma.providerMember.updateMany({ where: { orgId, role: 'owner' }, data: { takesJobs: false } });
    await prisma.providerMember.updateMany({ where: { orgId, role: 'operator' }, data: { removedAt: new Date() } });
    const sent = SentQuote.parse((await post(`/provider/bookings/${bookingId}/quote`, owner.auth, quote()).expect(200)).body);
    expect(sent.busyDates).toEqual([day(11), day(12)]);
  });

  it('QT-11: a quote not accepted by its expiry expires (its revision’s job; an older revision’s job does nothing); the sweep catches a lost job', async () => {
    const first = await requested();
    const queue = app.get<Queue>(getQueueToken(QueueName.BookingTimers));
    const handlers = app.get(OutboxHandlers);
    try {
      await post(`/provider/bookings/${first.bookingId}/quote`, first.owner.auth, quote()).expect(200);
      const until = expiresIn(24);
      await post(`/provider/bookings/${first.bookingId}/quote`, first.owner.auth, quote({ version: 1, expiresAt: until })).expect(200);
      await handlers.get('QuoteSent', 'booking.quote-expiry-timer')!(await event('QuoteSent', first.bookingId));
      const job = await queue.getJob(`quote-expiry_${first.bookingId}_2`);
      expect(job!.timestamp + job!.opts.delay!).toBeCloseTo(Date.parse(until), -4);

      await prisma.quote.updateMany({ where: { bookingId: first.bookingId }, data: { expiresAt: new Date(Date.now() - 1000) } });
      const expire = app.get(ExpireQuoteUseCase);
      expect(await expire.execute(first.bookingId, '1')).toBe(false);
      expect(await expire.execute(first.bookingId, '2')).toBe(true);
      expect(await prisma.booking.findUniqueOrThrow({ where: { id: first.bookingId } })).toMatchObject({ status: 'expired' });
      expect(await prisma.bookingStatusHistory.findFirstOrThrow({ where: { bookingId: first.bookingId, to: 'expired' } })).toMatchObject({ from: 'quote_sent', actorKind: 'system' });
      expect(await expire.execute(first.bookingId, '2')).toBe(false);

      // Both sides are told.
      const changed = await event('BookingStatusChanged', first.bookingId);
      await handlers.get('BookingStatusChanged', 'notifications.notify')!(changed);
      const types = (await prisma.notification.findMany({ where: { linkId: first.bookingId } })).map((l) => l.type).sort();
      expect(types).toEqual(['quote_expired', 'team_quote_expired']);

      const second = await requested();
      await post(`/provider/bookings/${second.bookingId}/quote`, second.owner.auth, quote()).expect(200);
      await prisma.quote.updateMany({ where: { bookingId: second.bookingId }, data: { expiresAt: new Date(Date.now() - 1000) } });
      const task = app.get(HousekeepingTasks).get('booking.quote-sweep');
      expect(task?.intervalMs).toBe(5 * 60_000);
      await task!.run();
      expect(await prisma.booking.findUniqueOrThrow({ where: { id: second.bookingId } })).toMatchObject({ status: 'expired' });
    } finally {
      for (const job of (await queue.getDelayed()).filter((j) => j.data.bookingId === first.bookingId)) await job.remove();
    }
  });

  it('QT-06: terms templates and the business’s saved terms; sending can save them; only the Owner or an Admin', async () => {
    const { owner, operator, bookingId } = await requested();
    const start = QuoteTermsOptions.parse((await get('/provider/quote-terms', owner.auth).expect(200)).body);
    expect(start.templates.map((t) => t.template)).toEqual(['flexible', 'standard', 'strict']);
    expect(start.saved).toBeNull();

    await post(`/provider/bookings/${bookingId}/quote`, owner.auth, quote({ terms: { template: 'custom', body: 'Our own terms.' }, saveTerms: true })).expect(200);
    expect(QuoteTermsOptions.parse((await get('/provider/quote-terms', owner.auth).expect(200)).body).saved).toMatchObject({ body: 'Our own terms.' });

    const replaced = QuoteTermsOptions.parse((await put('/provider/quote-terms/saved', owner.auth, { body: 'Newer terms.' }).expect(200)).body);
    expect(replaced.saved).toMatchObject({ body: 'Newer terms.' });
    await get('/provider/quote-terms', operator.auth).expect(403);
    await put('/provider/quote-terms/saved', operator.auth, { body: 'Mine' }).expect(403);
  });
});
