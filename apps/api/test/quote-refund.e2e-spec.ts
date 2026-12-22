import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import { ApiError, CancelledWithRefund, CustomerBooking, InvoiceView, PaidJob, PaymentScreen, ProviderBusiness, RefundView } from '@sernus/contracts';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { RunPaymentTimerUseCase } from '../src/modules/billing/application/payment-timers.js';
import { USER_ACCOUNT_REPOSITORY, type UserAccountRepository } from '../src/modules/identity/application/ports/user-account.repository.js';
import { SessionIssuer } from '../src/modules/identity/application/session-issuer.js';
import { STORAGE } from '../src/modules/media/application/ports/storage.port.js';
import { newId } from '../src/shared/domain/id.js';
import { addDays, localDate } from '../src/shared/domain/zoned-time.js';
import { OutboxHandlers } from '../src/shared/infrastructure/outbox/outbox-handlers.js';
import { PrismaService } from '../src/shared/infrastructure/prisma/prisma.service.js';
import { aUser } from './builders/user.builder.js';
import { FakeStorage } from './fakes/media.fakes.js';

// Requires Postgres (migrated) and Redis from `pnpm infra:up`. Real clock: quotes are days ahead.

const errorOf = (body: unknown) => ApiError.parse(body).error;
const ZONE = 'Asia/Jakarta';
const PIN = { lat: -6.241, lng: 106.992 }; // Bekasi
const HOUR = 3_600_000;

describe('Balance and refunds (e2e, roadmap 12.5)', () => {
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

  const member = async (orgId: string, role: 'operator' | 'admin', takesJobs = false) => {
    const who = await account('staff');
    const memberId = newId();
    await prisma.providerMember.create({ data: { id: memberId, orgId, userId: who.userId, role, takesJobs, joinedAt: new Date() } });
    return { ...who, memberId };
  };

  /** Runs one handler for this booking's committed events of `type` (what the worker does). */
  const runHandler = async (type: string, handler: string, bookingId: string) => {
    const fn = app.get(OutboxHandlers).get(type, handler)!;
    const rows = await prisma.outboxEvent.findMany({ where: { type, payload: { path: ['bookingId'], equals: bookingId } }, orderBy: { id: 'asc' } });
    for (const row of rows) await fn({ eventId: row.id, type: row.type, payload: row.payload, occurredAt: row.occurredAt.toISOString() });
  };

  /**
   * A live AC business with two operators, and a customer's quote job on days 11 and 12 (Rp 9.000.000),
   * accepted with a 20 % deposit (Rp 1.800.000), not paid yet.
   */
  const booked = async (deposit: { percent: number } | null = { percent: 20 }) => {
    const owner = await account('staff');
    const { id: orgId } = ProviderBusiness.parse((await http().post('/provider/business').set('authorization', owner.auth).expect(201)).body);
    const now = new Date();
    const ac = await prisma.category.findFirstOrThrow({ where: { slug: 'ac' } });
    const bekasi = await prisma.area.findFirstOrThrow({ where: { slug: 'bekasi' } });
    await prisma.providerOrg.update({
      where: { id: orgId },
      data: { name: `Refund ${orgId.slice(-6)}`, status: 'live', submittedAt: now, approvedAt: now, categoryId: ac.id, address: 'Jl. Ahmad Yani 1, Bekasi', lat: -6.24, lng: 106.99, areas: { create: [{ areaId: bekasi.id }] } },
    });
    await prisma.providerPaymentMethod.create({ data: { id: newId(), orgId, kind: 'bank', bank: 'bca', accountNumber: '1234567890', accountHolder: 'AC Teknik Jaya', isMain: true, createdAt: now } });
    const serviceId = newId();
    await prisma.serviceListing.create({
      data: { id: serviceId, orgId, serviceType: 'quote', title: 'New building AC setup', durationKind: 'full_day', minimumNoticeDays: 2, status: 'active', createdAt: now, updatedAt: now },
    });
    const operator = await member(orgId, 'operator');
    const other = await member(orgId, 'operator');
    const customer = await account('customer');
    const made = CustomerBooking.parse(
      (await post('/quote-requests', customer.auth, { providerId: orgId, serviceId, startDate: day(10), days: 2, address: { address: 'Jl. Melati 12, Bekasi', ...PIN }, answers: { units: 12 } }).expect(201)).body,
    );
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
    }).expect(200);
    await post(`/bookings/${made.id}/quote/accept`, customer.auth, { version: 1, revision: 1, termsAccepted: true }).expect(200);
    return { orgId, owner, operator, other, customer, bookingId: made.id };
  };


  type Booked = Awaited<ReturnType<typeof booked>>;
  const DEPOSIT = 1_800_000;
  const TOTAL = 9_000_000;

  /** A ready payment proof uploaded by `ownerId`. */
  const proof = async (ownerId: string) => {
    const id = newId();
    await prisma.mediaFile.create({
      data: { id, ownerId, purpose: 'payment_proof', status: 'ready', contentType: 'image/jpeg', size: 1000, objectKey: `media/${id}/full.jpg`, createdAt: new Date(), confirmedAt: new Date(), readyAt: new Date() },
    });
    return id;
  };
  const lines = (bookingId: string) => prisma.notification.findMany({ where: { linkId: bookingId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
  const versionOf = async (bookingId: string) => (await prisma.booking.findUniqueOrThrow({ where: { id: bookingId } })).version;

  /** The customer pays the deposit and the Owner confirms it: Booked. */
  const paid = async () => {
    const s = await booked();
    const sent = PaymentScreen.parse((await post(`/bookings/${s.bookingId}/payments`, s.customer.auth, { method: 'bank_transfer', proofMediaId: await proof(s.customer.userId) }).expect(201)).body);
    expect(sent).toMatchObject({ purpose: 'deposit', amount: DEPOSIT });
    expect(PaidJob.parse((await post(`/provider/bookings/${s.bookingId}/payment/confirm`, s.owner.auth, { paymentId: sent.payments[0]!.id }).expect(200)).body).status).toBe('booked');
    return s;
  };

  /** The PIC starts (the first day moved to within the hour), adds a photo, and the last day moved to today. */
  const readyToFinish = async (s: Booked) => {
    await post(`/provider/bookings/${s.bookingId}/pic`, s.owner.auth, { version: await versionOf(s.bookingId), memberId: s.operator.memberId }).expect(200);
    await prisma.booking.update({ where: { id: s.bookingId }, data: { scheduledAt: new Date(Date.now() + HOUR) } });
    await post(`/provider/jobs/${s.bookingId}/start`, s.operator.auth, { version: await versionOf(s.bookingId) }).expect(200);
    const photoId = newId();
    await prisma.mediaFile.create({
      data: { id: photoId, ownerId: s.operator.userId, purpose: 'work_evidence', status: 'ready', contentType: 'image/webp', size: 1000, objectKey: `media/${photoId}/full.webp`, createdAt: new Date(), confirmedAt: new Date(), readyAt: new Date() },
    });
    await post(`/provider/jobs/${s.bookingId}/evidence/photos`, s.operator.auth, { mediaId: photoId }).expect(200);
    const quote = await prisma.quote.findFirstOrThrow({ where: { bookingId: s.bookingId }, orderBy: { revision: 'desc' } });
    const schedule = quote.schedule as { date: string; start: string; end: string }[];
    await prisma.quote.update({ where: { bookingId_revision: { bookingId: s.bookingId, revision: quote.revision } }, data: { schedule: [schedule[0]!, { ...schedule[1]!, date: day(0) }] } });
  };
  const finish = async (s: Booked) =>
    InvoiceView.parse((await post(`/provider/jobs/${s.bookingId}/finish`, s.operator.auth, { version: await versionOf(s.bookingId) }).expect(200)).body.invoice);

  it('QT-16: the invoice starts from the quote’s lines with the deposit; the customer pays the balance by transfer; Completed', async () => {
    const s = await paid();
    await readyToFinish(s);
    const draft = await finish(s);
    expect(draft).toMatchObject({ status: 'draft', lines: [{ description: 'Install split units', qty: 12, unitPrice: 750_000 }], total: TOTAL, deposit: DEPOSIT, balance: TOTAL - DEPOSIT });
    await post(`/provider/bookings/${s.bookingId}/invoice/send`, s.owner.auth, { version: 0 }).expect(200);
    const screen = PaymentScreen.parse((await get(`/bookings/${s.bookingId}/payment`, s.customer.auth).expect(200)).body);
    expect(screen).toMatchObject({ purpose: 'invoice', amount: TOTAL - DEPOSIT, methods: ['bank_transfer'], canPay: true });
    expect(errorOf((await post(`/bookings/${s.bookingId}/payments`, s.customer.auth, { method: 'cash' }).expect(422)).body).code).toBe('METHOD_NOT_OFFERED');
    const sent = PaymentScreen.parse((await post(`/bookings/${s.bookingId}/payments`, s.customer.auth, { method: 'bank_transfer', proofMediaId: await proof(s.customer.userId) }).expect(201)).body);
    expect(sent.payments[0]).toMatchObject({ amount: TOTAL - DEPOSIT, status: 'pending' });
    expect(PaidJob.parse((await post(`/provider/bookings/${s.bookingId}/payment/confirm`, s.owner.auth, { paymentId: sent.payments[0]!.id }).expect(200)).body).status).toBe('completed');
  });

  it('an invoice below the deposit can’t be sent; equal to it, sending completes the booking with nothing to pay', async () => {
    const s = await paid();
    await readyToFinish(s);
    await finish(s);
    await http().put(`/provider/bookings/${s.bookingId}/invoice`).set('authorization', s.owner.auth).set('idempotency-key', newId()).send({ version: 0, lines: [{ description: 'Partial install', qty: 1, unitPrice: DEPOSIT - 1 }] }).expect(200);
    expect(errorOf((await post(`/provider/bookings/${s.bookingId}/invoice/send`, s.owner.auth, { version: 1 }).expect(422)).body)).toMatchObject({ code: 'INVOICE_BELOW_DEPOSIT', details: { deposit: DEPOSIT } });
    await http().put(`/provider/bookings/${s.bookingId}/invoice`).set('authorization', s.owner.auth).set('idempotency-key', newId()).send({ version: 1, lines: [{ description: 'Partial install', qty: 1, unitPrice: DEPOSIT }] }).expect(200);
    expect(InvoiceView.parse((await post(`/provider/bookings/${s.bookingId}/invoice/send`, s.owner.auth, { version: 2 }).expect(200)).body)).toMatchObject({ status: 'paid', balance: 0 });
    expect((await prisma.booking.findUniqueOrThrow({ where: { id: s.bookingId } })).status).toBe('completed');
    expect(await prisma.adminFeeEntry.count({ where: { bookingId: s.bookingId } })).toBe(1);
  });

  it('QT-18: the customer asked to cancel: the Owner sets a partial refund; days freed; the refund is due in 3 days; the proof finishes it', async () => {
    const s = await paid();
    const version = await versionOf(s.bookingId);
    expect(errorOf((await post(`/provider/bookings/${s.bookingId}/cancel`, s.owner.auth, { version, reason: 'Moved' }).expect(422)).body).code).toBe('DEPOSIT_PAID');
    expect((await post(`/provider/bookings/${s.bookingId}/cancel-with-refund`, s.operator.auth, { version, askedBy: 'provider', reason: 'x' })).status).toBe(403);
    expect(errorOf((await post(`/provider/bookings/${s.bookingId}/cancel-with-refund`, s.owner.auth, { version, askedBy: 'customer', refund: { kind: 'partial', amount: DEPOSIT }, reason: 'x' }).expect(422)).body)).toMatchObject({ code: 'REFUND_TOO_LARGE', details: { deposit: DEPOSIT } });

    const done = CancelledWithRefund.parse(
      (await post(`/provider/bookings/${s.bookingId}/cancel-with-refund`, s.owner.auth, { version, askedBy: 'customer', refund: { kind: 'partial', amount: 900_000 }, reason: 'Customer moved the opening' }).expect(200)).body,
    );
    expect(done).toMatchObject({ status: 'cancelled', refund: { status: 'due', amount: 900_000, deposit: DEPOSIT, askedBy: 'customer', reason: 'Customer moved the opening', proof: null } });
    expect(Date.parse(done.refund.dueBy!) - Date.parse(done.refund.cancelledAt)).toBe(3 * 24 * HOUR);
    expect(await prisma.slotHold.count({ where: { bookingId: s.bookingId, releasedAt: null } })).toBe(0);
    expect(RefundView.parse((await get(`/bookings/${s.bookingId}/refund`, s.customer.auth).expect(200)).body)).toEqual(done.refund);
    expect((await get(`/provider/bookings/${s.bookingId}/refund`, s.operator.auth)).status).toBe(404);

    // The customer and the team are told; the refund waits in Needs action until the proof.
    for (const [type, handler] of [['BookingStatusChanged', 'notifications.notify'], ['RefundDue', 'notifications.notify']] as const) await runHandler(type, handler, s.bookingId);
    const told = await lines(s.bookingId);
    expect(told.filter((l) => l.type === 'booking_cancelled_refund').map((l) => l.recipientKey)).toEqual([`u:${s.customer.userId}`]);
    expect(told.find((l) => l.type === 'refund_due')).toMatchObject({ recipientKey: `m:${s.orgId}`, kind: 'action', resolvedAt: null });

    expect(errorOf((await post(`/provider/bookings/${s.bookingId}/refund/proof`, s.owner.auth, { proofMediaId: await proof(s.customer.userId) }).expect(422)).body).code).toBe('INVALID_PROOF');
    const refunded = RefundView.parse((await post(`/provider/bookings/${s.bookingId}/refund/proof`, s.owner.auth, { proofMediaId: await proof(s.owner.userId) }).expect(200)).body);
    expect(refunded).toMatchObject({ status: 'refunded', dueBy: null, proof: { status: 'ready' } });
    expect(errorOf((await post(`/provider/bookings/${s.bookingId}/refund/proof`, s.owner.auth, { proofMediaId: await proof(s.owner.userId) }).expect(422)).body).code).toBe('REFUND_DONE');
    await runHandler('RefundRecorded', 'notifications.notify', s.bookingId);
    const after = await lines(s.bookingId);
    expect(after.find((l) => l.type === 'refund_due')?.resolvedAt).not.toBeNull();
    expect(after.filter((l) => l.type === 'refund_sent').map((l) => l.recipientKey)).toEqual([`u:${s.customer.userId}`]);
  });

  it('QT-19: the provider asked: always the whole deposit; no refund: nothing due', async () => {
    const mine = await paid();
    const full = CancelledWithRefund.parse((await post(`/provider/bookings/${mine.bookingId}/cancel-with-refund`, mine.owner.auth, { version: await versionOf(mine.bookingId), askedBy: 'provider', reason: 'Team unavailable' }).expect(200)).body);
    expect(full.refund).toMatchObject({ status: 'due', amount: DEPOSIT, askedBy: 'provider' });
    const theirs = await paid();
    const none = CancelledWithRefund.parse(
      (await post(`/provider/bookings/${theirs.bookingId}/cancel-with-refund`, theirs.owner.auth, { version: await versionOf(theirs.bookingId), askedBy: 'customer', refund: { kind: 'none' }, reason: 'Inside 7 days: no refund' }).expect(200)).body,
    );
    expect(none.refund).toMatchObject({ status: 'none', amount: 0, dueBy: null });
    expect(await prisma.outboxEvent.count({ where: { type: 'RefundDue', payload: { path: ['bookingId'], equals: theirs.bookingId } } })).toBe(0);
  });

  it('the refund reminders: one is raised while due, none once refunded', async () => {
    const s = await paid();
    await post(`/provider/bookings/${s.bookingId}/cancel-with-refund`, s.owner.auth, { version: await versionOf(s.bookingId), askedBy: 'provider', reason: 'Team unavailable' }).expect(200);
    const refund = await prisma.refund.findUniqueOrThrow({ where: { bookingId: s.bookingId } });
    expect(await app.get(RunPaymentTimerUseCase).execute({ kind: 'refund-reminder', refundId: refund.id, n: 1 })).toBe(true);
    expect(await prisma.outboxEvent.count({ where: { type: 'RefundReminderDue', payload: { path: ['bookingId'], equals: s.bookingId } } })).toBe(1);
    await post(`/provider/bookings/${s.bookingId}/refund/proof`, s.owner.auth, { proofMediaId: await proof(s.owner.userId) }).expect(200);
    expect(await app.get(RunPaymentTimerUseCase).execute({ kind: 'refund-reminder', refundId: refund.id, n: 2 })).toBe(false);
  });

  it('only a quote with its deposit paid, while Booked', async () => {
    const s = await booked();
    expect(errorOf((await post(`/provider/bookings/${s.bookingId}/cancel-with-refund`, s.owner.auth, { version: await versionOf(s.bookingId), askedBy: 'provider', reason: 'x' }).expect(422)).body)).toMatchObject({ code: 'DEPOSIT_NOT_PAID', details: { status: 'deposit_due' } });
    const started = await paid();
    await readyToFinish(started);
    expect(errorOf((await post(`/provider/bookings/${started.bookingId}/cancel-with-refund`, started.owner.auth, { version: await versionOf(started.bookingId), askedBy: 'provider', reason: 'x' }).expect(422)).body)).toMatchObject({ code: 'INVALID_TRANSITION', details: { status: 'on_progress' } });
  });
});
