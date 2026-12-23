import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import { AcceptedQuote, ApiError, CustomerBooking, CustomerBookingDetail, PaidJob, PaymentScreen, ProviderBusiness, SentQuote, depositAmount } from '@sernus/contracts';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { ExpireDepositUseCase, SweepDepositsUseCase } from '../src/modules/booking/application/booking-timers.use-case.js';
import { USER_ACCOUNT_REPOSITORY, type UserAccountRepository } from '../src/modules/identity/application/ports/user-account.repository.js';
import { SessionIssuer } from '../src/modules/identity/application/session-issuer.js';
import { STORAGE } from '../src/modules/media/application/ports/storage.port.js';
import { newId } from '../src/shared/domain/id.js';
import { addDays, localDate } from '../src/shared/domain/zoned-time.js';
import { PrismaService } from '../src/shared/infrastructure/prisma/prisma.service.js';
import { drainSweep } from './support/sweeps.js';
import { aUser } from './builders/user.builder.js';
import { FakeStorage } from './fakes/media.fakes.js';

// Requires Postgres (migrated) and Redis from `pnpm infra:up`. Real clock: quotes are days ahead.

const errorOf = (body: unknown) => ApiError.parse(body).error;
const ZONE = 'Asia/Jakarta';
const PIN = { lat: -6.241, lng: 106.992 }; // Bekasi
const HOUR = 3_600_000;

describe('Accept and deposit (e2e, roadmap 12.3)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const http = () => request(app.getHttpServer());
  const day = (n: number) => addDays(localDate(new Date(), ZONE), n);
  const post = (path: string, auth: string, body: Record<string, unknown> = {}) => http().post(path).set('authorization', auth).set('idempotency-key', newId()).send(body);
  const get = (path: string, auth: string) => http().get(path).set('authorization', auth);

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ThrottlerGuard)
      .useValue({ canActivate: () => true })
      .overrideProvider(STORAGE)
      .useValue(new FakeStorage())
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

  /** A ready payment proof uploaded by `ownerId`. */
  const proof = async (ownerId: string) => {
    const id = newId();
    await prisma.mediaFile.create({
      data: { id, ownerId, purpose: 'payment_proof', status: 'ready', contentType: 'image/jpeg', size: 1000, objectKey: `media/${id}/full.jpg`, createdAt: new Date(), confirmedAt: new Date(), readyAt: new Date() },
    });
    return id;
  };

  /**
   * A live AC business with a bank account, its owner and an operator, and a customer's request
   * the Owner has quoted (days 11 and 12; a 30% deposit unless `deposit` says otherwise).
   */
  const quoted = async (deposit: { percent: number } | null = { percent: 30 }) => {
    const owner = await account('staff');
    const { id: orgId } = ProviderBusiness.parse((await http().post('/provider/business').set('authorization', owner.auth).expect(201)).body);
    const now = new Date();
    const ac = await prisma.category.findFirstOrThrow({ where: { slug: 'ac' } });
    const bekasi = await prisma.area.findFirstOrThrow({ where: { slug: 'bekasi' } });
    await prisma.providerOrg.update({
      where: { id: orgId },
      data: { name: `Accept ${orgId.slice(-6)}`, status: 'live', submittedAt: now, approvedAt: now, categoryId: ac.id, address: 'Jl. Ahmad Yani 1, Bekasi', lat: -6.24, lng: 106.99, areas: { create: [{ areaId: bekasi.id }] } },
    });
    await prisma.providerPaymentMethod.create({ data: { id: newId(), orgId, kind: 'bank', bank: 'bca', accountNumber: '1234567890', accountHolder: 'AC Teknik Jaya', isMain: true, createdAt: now } });
    const serviceId = newId();
    await prisma.serviceListing.create({
      data: { id: serviceId, orgId, serviceType: 'quote', title: 'New building AC setup', durationKind: 'full_day', minimumNoticeDays: 2, status: 'active', createdAt: now, updatedAt: now },
    });
    const operator = await account('staff');
    const operatorMemberId = newId();
    await prisma.providerMember.create({ data: { id: operatorMemberId, orgId, userId: operator.userId, role: 'operator', joinedAt: now } });
    const customer = await account('customer');
    const made = CustomerBooking.parse(
      (await post('/quote-requests', customer.auth, { providerId: orgId, serviceId, startDate: day(10), days: 2, address: { address: 'Jl. Melati 12, Bekasi', ...PIN }, answers: { units: 12 } }).expect(201)).body,
    );
    const sent = SentQuote.parse(
      (
        await post(`/provider/bookings/${made.id}/quote`, owner.auth, {
          version: 0,
          lines: [{ description: 'Install split units', qty: 12, unitPrice: 750_000 }],
          schedule: [
            { date: day(11), start: '09:00', end: '15:00' },
            { date: day(12), start: '08:00', end: '17:00' },
          ],
          deposit,
          terms: { template: 'standard', body: 'Full refund until 7 days before the first day.' },
          expiresAt: new Date(Date.now() + 72 * HOUR).toISOString(),
        }).expect(200)
      ).body,
    );
    return { orgId, owner, operator, operatorMemberId, customer, bookingId: made.id, quote: sent.quote };
  };

  type Quoted = Awaited<ReturnType<typeof quoted>>;
  const accept = (s: Quoted, body: Record<string, unknown> = {}) => post(`/bookings/${s.bookingId}/quote/accept`, s.customer.auth, { version: 1, revision: 1, termsAccepted: true, ...body });
  const holds = (bookingId: string) => prisma.slotHold.findMany({ where: { bookingId, releasedAt: null }, orderBy: { start: 'asc' } });
  const transfer = async (s: Quoted) => PaymentScreen.parse((await post(`/bookings/${s.bookingId}/payments`, s.customer.auth, { method: 'bank_transfer', proofMediaId: await proof(s.customer.userId) }).expect(201)).body);

  it('QT-08: a quote with no deposit is Booked on accept, and its days are held', async () => {
    const s = await quoted(null);
    const accepted = AcceptedQuote.parse((await accept(s).expect(200)).body);
    expect(accepted).toMatchObject({ id: s.bookingId, status: 'booked', version: 2, deposit: null });
    expect((await holds(s.bookingId)).length).toBe(2);
    const mine = CustomerBookingDetail.parse((await get(`/bookings/${s.bookingId}`, s.customer.auth).expect(200)).body);
    expect(mine).toMatchObject({ status: 'booked', deposit: null });
  });

  it('accepting needs the latest revision and the terms; only the booking’s customer can accept', async () => {
    const s = await quoted(null);
    expect((await accept(s, { termsAccepted: false }).expect(400)).body.error.code).toBe('VALIDATION_FAILED');
    expect(errorOf((await post(`/bookings/${s.bookingId}/quote/accept`, (await account('customer')).auth, { version: 1, revision: 1, termsAccepted: true }).expect(404)).body).code).toBe('NOT_FOUND');
    await post(`/provider/bookings/${s.bookingId}/quote`, s.owner.auth, {
      version: 1,
      lines: [{ description: 'All in', qty: 1, unitPrice: 8_000_000 }],
      schedule: [{ date: day(11), start: '09:00', end: '15:00' }],
      deposit: null,
      terms: { template: 'standard', body: 'Full refund until 7 days before the first day.' },
      expiresAt: new Date(Date.now() + 48 * HOUR).toISOString(),
    }).expect(200);
    expect(errorOf((await accept(s, { version: 2, revision: 1 }).expect(422)).body)).toMatchObject({ code: 'QUOTE_REVISION_STALE', details: { latest: 2 } });
    expect((await holds(s.bookingId)).length).toBe(0);
  });

  it('QT-08 (taken): nobody free on a quoted day refuses the accept and holds nothing', async () => {
    const s = await quoted(null);
    await prisma.providerMember.updateMany({ where: { orgId: s.orgId, role: 'owner' }, data: { takesJobs: false } });
    const requestId = newId();
    await prisma.dayOffRequest.create({
      data: { id: requestId, orgId: s.orgId, memberId: s.operatorMemberId, status: 'approved', requestedBy: s.owner.userId, requestedAt: new Date(), days: { create: [{ orgId: s.orgId, memberId: s.operatorMemberId, date: new Date(`${day(12)}T00:00:00Z`) }] } },
    });
    expect(errorOf((await accept(s).expect(422)).body)).toMatchObject({ code: 'QUOTE_DAYS_TAKEN', details: { dates: [day(12)] } });
    expect((await holds(s.bookingId)).length).toBe(0);
    expect((await prisma.booking.findUniqueOrThrow({ where: { id: s.bookingId } })).status).toBe('quote_sent');
  });

  it('QT-09: with a deposit it is Deposit due; the customer sends proof, nobody can cancel while it waits, the Owner confirms: Booked', async () => {
    const s = await quoted();
    const amount = depositAmount(s.quote.total, 30);
    const accepted = AcceptedQuote.parse((await accept(s).expect(200)).body);
    expect(accepted).toMatchObject({ status: 'deposit_due', deposit: { amount, proofWaiting: false, paidAt: null } });
    const dueBy = new Date(accepted.deposit!.dueBy!).getTime();
    expect(Math.abs(dueBy - (Date.now() + 24 * HOUR))).toBeLessThan(60_000);
    expect((await holds(s.bookingId)).length).toBe(2);

    const screen = PaymentScreen.parse((await get(`/bookings/${s.bookingId}/payment`, s.customer.auth).expect(200)).body);
    expect(screen).toMatchObject({ purpose: 'deposit', amount, methods: ['bank_transfer'], canPay: true, dueBy: accepted.deposit!.dueBy, payments: [] });
    expect(errorOf((await post(`/bookings/${s.bookingId}/payments`, s.customer.auth, { method: 'cash' }).expect(422)).body).code).toBe('METHOD_NOT_OFFERED');

    const sent = await transfer(s);
    expect(sent).toMatchObject({ canPay: false, dueBy: null, payments: [{ amount, status: 'pending' }] });
    expect(errorOf((await post(`/bookings/${s.bookingId}/cancel`, s.customer.auth, { version: 3, reason: 'changed_plans' }).expect(422)).body).code).toBe('DEPOSIT_PROOF_WAITING');
    expect(errorOf((await post(`/provider/bookings/${s.bookingId}/cancel`, s.owner.auth, { version: 3, reason: 'No team' }).expect(422)).body).code).toBe('DEPOSIT_PROOF_WAITING');

    // An operator is not on the job yet: the deposit isn't theirs to see.
    expect(errorOf((await get(`/provider/bookings/${s.bookingId}/payment`, s.operator.auth).expect(404)).body).code).toBe('NOT_FOUND');
    const paid = PaidJob.parse((await post(`/provider/bookings/${s.bookingId}/payment/confirm`, s.owner.auth, { paymentId: sent.payments[0]!.id }).expect(200)).body);
    expect(paid).toMatchObject({ id: s.bookingId, status: 'booked', payment: { purpose: 'deposit', canPay: false, payments: [{ status: 'confirmed' }] } });

    const mine = CustomerBookingDetail.parse((await get(`/bookings/${s.bookingId}`, s.customer.auth).expect(200)).body);
    expect(mine.status).toBe('booked');
    expect(mine.deposit).toMatchObject({ amount, dueBy: null, proofWaiting: false });
    expect(mine.deposit!.paidAt).not.toBeNull();
    expect(errorOf((await post(`/bookings/${s.bookingId}/cancel`, s.customer.auth, { version: mine.version, reason: 'changed_plans' }).expect(422)).body).code).toBe('DEPOSIT_PAID');
    expect((await holds(s.bookingId)).length).toBe(2);
  });

  it('SA-02b (13.3): a proof waiting at suspension can still be decided, but rejecting it cancels the quote; no new proof while suspended', async () => {
    const s = await quoted();
    await accept(s).expect(200);
    const first = await transfer(s);
    const suspend = () => prisma.providerOrg.update({ where: { id: s.orgId }, data: { status: 'suspended', suspendedReason: 'Test suspension', suspendedAt: new Date() } });
    await suspend();
    await post(`/provider/bookings/${s.bookingId}/payment/reject`, s.owner.auth, { paymentId: first.payments[0]!.id, reason: 'amount_mismatch', note: null }).expect(200);
    const booking = await prisma.booking.findUniqueOrThrow({ where: { id: s.bookingId } });
    expect(booking.status).toBe('cancelled');
    expect(await prisma.bookingStatusHistory.findFirstOrThrow({ where: { bookingId: s.bookingId, to: 'cancelled' } })).toMatchObject({ actorKind: 'system', reasonCode: 'provider_suspended' });
    expect((await holds(s.bookingId)).length).toBe(0);
    await post(`/bookings/${s.bookingId}/payments`, s.customer.auth, { method: 'bank_transfer', proofMediaId: await proof(s.customer.userId) }).expect(422);

    // Another quote of a suspended business, still Deposit due with no proof: none is taken.
    const t = await quoted();
    await accept(t).expect(200);
    await prisma.providerOrg.update({ where: { id: t.orgId }, data: { status: 'suspended', suspendedReason: 'Test suspension', suspendedAt: new Date() } });
    const refused = await post(`/bookings/${t.bookingId}/payments`, t.customer.auth, { method: 'bank_transfer', proofMediaId: await proof(t.customer.userId) }).expect(422);
    expect(errorOf(refused.body).code).toBe('PROVIDER_SUSPENDED');
    expect(await prisma.payment.count({ where: { bookingId: t.bookingId } })).toBe(0);
  });

  it('QT-10: a rejected proof gives a fresh deadline; the customer pays again by transfer', async () => {
    const s = await quoted();
    await accept(s).expect(200);
    const first = await transfer(s);
    const rejected = PaymentScreen.parse(
      (await post(`/provider/bookings/${s.bookingId}/payment/reject`, s.owner.auth, { paymentId: first.payments[0]!.id, reason: 'amount_mismatch', note: null }).expect(200)).body,
    );
    expect(rejected).toMatchObject({ canPay: true, payments: [{ status: 'rejected', rejection: { reason: 'amount_mismatch' } }] });
    expect(new Date(rejected.dueBy!).getTime()).toBeGreaterThan(Date.now() + 5 * HOUR);
    const again = await transfer(s);
    expect(again.payments.map((p) => p.status)).toEqual(['pending', 'rejected']);
    expect((await prisma.booking.findUniqueOrThrow({ where: { id: s.bookingId } })).status).toBe('deposit_due');
  });

  it('the customer or the Owner can cancel while the deposit is due (no proof sent); the days are freed', async () => {
    const s = await quoted();
    await accept(s).expect(200);
    await post(`/bookings/${s.bookingId}/cancel`, s.customer.auth, { version: 2, reason: 'changed_plans' }).expect(200);
    expect((await prisma.booking.findUniqueOrThrow({ where: { id: s.bookingId } })).status).toBe('cancelled');
    expect((await holds(s.bookingId)).length).toBe(0);

    const t = await quoted();
    await accept(t).expect(200);
    await post(`/provider/bookings/${t.bookingId}/cancel`, t.owner.auth, { version: 2, reason: 'No team those days' }).expect(200);
    expect((await holds(t.bookingId)).length).toBe(0);
  });

  it('a deposit not paid by its deadline cancels the booking (the job, then the sweep) and frees the days; a waiting proof never expires', async () => {
    const s = await quoted();
    await accept(s).expect(200);
    const past = new Date(Date.now() - 60_000);
    await prisma.booking.update({ where: { id: s.bookingId }, data: { depositDueBy: past } });
    expect(await app.get(ExpireDepositUseCase).execute(s.bookingId, past.toISOString())).toBe(true);
    expect(await prisma.booking.findUniqueOrThrow({ where: { id: s.bookingId } })).toMatchObject({ status: 'cancelled' });
    expect((await holds(s.bookingId)).length).toBe(0);
    const changed = await prisma.outboxEvent.findFirstOrThrow({ where: { type: 'BookingStatusChanged', payload: { path: ['bookingId'], equals: s.bookingId } }, orderBy: { occurredAt: 'desc' } });
    expect(changed.payload).toMatchObject({ from: 'deposit_due', to: 'cancelled', actorKind: 'system', cancellation: 'auto_cancelled' });

    const t = await quoted();
    await accept(t).expect(200);
    await prisma.booking.update({ where: { id: t.bookingId }, data: { depositDueBy: past } });
    await drainSweep(() => app.get(SweepDepositsUseCase).execute());
    expect((await prisma.booking.findUniqueOrThrow({ where: { id: t.bookingId } })).status).toBe('cancelled');

    const u = await quoted();
    await accept(u).expect(200);
    await transfer(u);
    await prisma.booking.update({ where: { id: u.bookingId }, data: { depositDueBy: past } });
    await drainSweep(() => app.get(SweepDepositsUseCase).execute());
    expect(await app.get(ExpireDepositUseCase).execute(u.bookingId, past.toISOString())).toBe(false);
    expect((await prisma.booking.findUniqueOrThrow({ where: { id: u.bookingId } })).status).toBe('deposit_due');
  });
});
