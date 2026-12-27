import type { INestApplication } from '@nestjs/common';
import { getQueueToken } from '@nestjs/bullmq';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import { ApiError, CustomerBooking, CustomerBookingDetail, InvoiceView, MediaView, PaidJob, PaymentScreen, ProviderBusiness } from '@sernus/contracts';
import type { Queue } from 'bullmq';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { USER_ACCOUNT_REPOSITORY, type UserAccountRepository } from '../src/modules/identity/application/ports/user-account.repository.js';
import { SessionIssuer } from '../src/modules/identity/application/session-issuer.js';
import { RunPaymentTimerUseCase } from '../src/modules/billing/application/payment-timers.js';
import { STORAGE } from '../src/modules/media/application/ports/storage.port.js';
import { newId } from '../src/shared/domain/id.js';
import { addDays, localDate } from '../src/shared/domain/zoned-time.js';
import { OutboxHandlers } from '../src/shared/infrastructure/outbox/outbox-handlers.js';
import { PrismaService } from '../src/shared/infrastructure/prisma/prisma.service.js';
import { QueueName } from '../src/shared/infrastructure/queues/queue-names.js';
import { aUser } from './builders/user.builder.js';
import { FakeStorage } from './fakes/media.fakes.js';

// Requires Postgres (migrated) and Redis from `pnpm infra:up`. Real clock: a booking is booked days ahead, then its
// start is moved to just under 2 hours from now, so it can go On the way, On progress, Finished and be invoiced.

const errorOf = (body: unknown) => ApiError.parse(body).error;
const ZONE = 'Asia/Jakarta';
const PIN = { lat: -6.241, lng: 106.992 };
const HOUR = 3_600_000;

describe('Paying the final invoice (e2e, roadmap 9.2)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const http = () => request(app.getHttpServer());
  const day = (n: number) => addDays(localDate(new Date(), ZONE), n);
  const at = (date: string, time: string) => new Date(`${date}T${time}:00+07:00`).toISOString();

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

  const member = async (orgId: string, role: 'admin' | 'operator') => {
    const who = await account('staff');
    const id = newId();
    await prisma.providerMember.create({ data: { id, orgId, userId: who.userId, role, joinedAt: new Date() } });
    return { ...who, memberId: id };
  };

  const post = (path: string, auth: string, body: Record<string, unknown> = {}) => http().post(path).set('authorization', auth).set('idempotency-key', newId()).send(body);
  const get = (path: string, auth: string) => http().get(path).set('authorization', auth);

  /** A ready file of `purpose` uploaded by `ownerId` (what media's upload and processing leave behind). */
  const file = async (ownerId: string, purpose: 'work_evidence' | 'payment_proof' | 'qris_code') => {
    const id = newId();
    await prisma.mediaFile.create({
      data: { id, ownerId, purpose, status: 'ready', contentType: 'image/jpeg', size: 1000, objectKey: `media/${id}/full.jpg`, createdAt: new Date(), confirmedAt: new Date(), readyAt: new Date() },
    });
    return id;
  };

  /** Runs one outbox handler for this booking's committed events of `type` (what the worker does), twice: delivery is at least once. */
  const runHandler = async (type: string, handler: string, bookingId: string) => {
    const fn = app.get(OutboxHandlers).get(type, handler)!;
    const rows = await prisma.outboxEvent.findMany({ where: { type, payload: { path: ['bookingId'], equals: bookingId } }, orderBy: { id: 'asc' } });
    for (const row of [...rows, ...rows]) await fn({ eventId: row.id, type: row.type, payload: row.payload, occurredAt: row.occurredAt.toISOString() });
  };

  /**
   * A live AC business with a main bank account and a QR code, an Admin and two Operators, and a booking
   * Finished by `operator` with its invoice submitted (Rp 150.000).
   */
  const invoiced = async () => {
    const owner = await account('staff');
    const { id: orgId } = ProviderBusiness.parse((await http().post('/provider/business').set('authorization', owner.auth).expect(201)).body);
    const now = new Date();
    const ac = await prisma.category.findFirstOrThrow({ where: { slug: 'ac' } });
    const bekasi = await prisma.area.findFirstOrThrow({ where: { slug: 'bekasi' } });
    await prisma.providerOrg.update({
      where: { id: orgId },
      data: { name: `Pay ${orgId.slice(-6)}`, status: 'live', submittedAt: now, approvedAt: now, categoryId: ac.id, address: 'Jl. Ahmad Yani 1, Bekasi', lat: -6.24, lng: 106.99, areas: { create: [{ areaId: bekasi.id }] } },
    });
    const qris = await file(owner.userId, 'qris_code');
    await prisma.mediaFile.update({ where: { id: qris }, data: { subjectType: 'provider', subjectId: orgId } });
    await prisma.providerPaymentMethod.createMany({
      data: [
        { id: newId(), orgId, kind: 'bank', bank: 'bca', accountNumber: '1234567890', accountHolder: 'AC Teknik Jaya', isMain: true, createdAt: now },
        { id: newId(), orgId, kind: 'qris', qrisMediaId: qris, createdAt: now },
      ],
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
    const id = booking.id;
    await post(`/provider/bookings/${id}/confirm`, admin.auth, { version: 0, memberId: operator.memberId }).expect(200);
    await prisma.booking.update({ where: { id }, data: { scheduledAt: new Date(Date.now() + 2 * HOUR - 60_000), endsAt: new Date(Date.now() + 3 * HOUR) } });
    const point = { clientPointId: 'p0', lat: PIN.lat + 0.01, lng: PIN.lng, accuracy: 10, recordedAt: new Date().toISOString() };
    await post(`/provider/jobs/${id}/start-trip`, operator.auth, { version: 1, point }).expect(200);
    await post(`/provider/jobs/${id}/start`, operator.auth, { version: 2 }).expect(200);
    // What the worker does when the booking leaves On the way: the trip ends (else it stays open for the running-late sweep).
    await runHandler('BookingStatusChanged', 'tracking.end-trip', id);
    await post(`/provider/jobs/${id}/evidence/photos`, operator.auth, { mediaId: await file(operator.userId, 'work_evidence') }).expect(200);
    await post(`/provider/jobs/${id}/finish`, operator.auth, { version: 3 }).expect(200);
    const sent = InvoiceView.parse((await post(`/provider/bookings/${id}/invoice/send`, admin.auth, { version: 0 }).expect(200)).body);
    return { orgId, owner, admin, operator, other, customer, id, total: sent.total };
  };

  type Setup = Awaited<ReturnType<typeof invoiced>>;
  const pay = async (s: Setup, body: Record<string, unknown>) => PaymentScreen.parse((await post(`/bookings/${s.id}/payments`, s.customer.auth, body).expect(201)).body);
  const transfer = async (s: Setup) => pay(s, { method: 'bank_transfer', proofMediaId: await file(s.customer.userId, 'payment_proof') });
  const statusOf = async (s: Setup) => (await prisma.booking.findUniqueOrThrow({ where: { id: s.id } })).status;

  it('PY-01: the customer sees where to pay, transfers with proof, and the Admin confirms: Completed and the invoice paid', async () => {
    const s = await invoiced();
    const before = PaymentScreen.parse((await get(`/bookings/${s.id}/payment`, s.customer.auth).expect(200)).body);
    expect(before).toMatchObject({ bookingId: s.id, amount: s.total, methods: ['bank_transfer', 'qris', 'cash'], bank: { bank: 'bca', accountNumber: '1234567890', accountHolder: 'AC Teknik Jaya' }, canPay: true, payments: [] });
    expect(before.qris?.url).toBeTruthy();

    const paid = await transfer(s);
    expect(paid.canPay).toBe(false);
    expect(paid.payments[0]).toMatchObject({ method: 'bank_transfer', amount: s.total, status: 'pending', decidedAt: null });
    expect(paid.payments[0]!.proof?.url).toBeTruthy();
    const proofId = paid.payments[0]!.proof!.id;

    // The proof: the customer, the Owner and Admins, and the member on the job; nobody else.
    expect(MediaView.parse((await get(`/media/${proofId}`, s.admin.auth).expect(200)).body).url).not.toBeNull();
    await get(`/media/${proofId}`, s.operator.auth).expect(200);
    expect(errorOf((await get(`/media/${proofId}`, s.other.auth).expect(404)).body).code).toBe('NOT_FOUND');
    expect(errorOf((await get(`/media/${proofId}`, (await account('customer')).auth).expect(404)).body).code).toBe('NOT_FOUND');

    const team = PaymentScreen.parse((await get(`/provider/bookings/${s.id}/payment`, s.admin.auth).expect(200)).body);
    expect(team.payments.map((p) => p.status)).toEqual(['pending']);
    await get(`/provider/bookings/${s.id}/payment`, s.other.auth).expect(404);

    expect(errorOf((await post(`/provider/bookings/${s.id}/payment/confirm`, s.operator.auth, { paymentId: paid.payments[0]!.id }).expect(403)).body).code).toBe('FORBIDDEN');
    const done = PaidJob.parse((await post(`/provider/bookings/${s.id}/payment/confirm`, s.admin.auth, { paymentId: paid.payments[0]!.id }).expect(200)).body);
    expect(done).toMatchObject({ id: s.id, status: 'completed', version: 5 });
    expect(done.payment.payments[0]).toMatchObject({ status: 'confirmed' });
    expect(await statusOf(s)).toBe('completed');
    expect(InvoiceView.parse((await get(`/bookings/${s.id}/invoice`, s.customer.auth).expect(200)).body).status).toBe('paid');
    const detail = CustomerBookingDetail.parse((await get(`/bookings/${s.id}`, s.customer.auth).expect(200)).body);
    expect(detail.status).toBe('completed');

    const events = await prisma.outboxEvent.findMany({ where: { payload: { path: ['bookingId'], equals: s.id }, type: { in: ['PaymentSubmitted', 'PaymentConfirmed'] } }, orderBy: { id: 'asc' } });
    expect(events.map((e) => e.type)).toEqual(['PaymentSubmitted', 'PaymentConfirmed']);
    expect(JSON.stringify(events.map((e) => e.payload))).not.toContain('1234567890');
  });

  it('PY-03: the Admin rejects a proof with a reason; the customer sees it and pays again by QRIS', async () => {
    const s = await invoiced();
    const first = await transfer(s);
    expect(errorOf((await post(`/bookings/${s.id}/payments`, s.customer.auth, { method: 'cash' }).expect(422)).body).code).toBe('PAYMENT_OPEN');
    const rejected = PaymentScreen.parse(
      (await post(`/provider/bookings/${s.id}/payment/reject`, s.admin.auth, { paymentId: first.payments[0]!.id, reason: 'amount_mismatch', note: ' Only Rp 100.000 came in ' }).expect(200)).body,
    );
    expect(rejected.payments[0]).toMatchObject({ status: 'rejected', rejection: { reason: 'amount_mismatch', note: 'Only Rp 100.000 came in' } });
    const seen = PaymentScreen.parse((await get(`/bookings/${s.id}/payment`, s.customer.auth).expect(200)).body);
    expect(seen).toMatchObject({ canPay: true, payments: [{ status: 'rejected', rejection: { reason: 'amount_mismatch' } }] });
    const again = await pay(s, { method: 'qris', proofMediaId: await file(s.customer.userId, 'payment_proof') });
    expect(again.payments.map((p) => [p.method, p.status])).toEqual([
      ['qris', 'pending'],
      ['bank_transfer', 'rejected'],
    ]);
    expect(await statusOf(s)).toBe('finished');
  });

  it('PY-04/05/06: cash — the customer taps I paid in cash, the Admin can’t confirm, the operator who did the job does', async () => {
    const s = await invoiced();
    const cash = await pay(s, { method: 'cash' });
    expect(cash.payments[0]).toMatchObject({ method: 'cash', status: 'pending', proof: null });
    const paymentId = cash.payments[0]!.id;
    expect(errorOf((await post(`/provider/bookings/${s.id}/payment/confirm`, s.admin.auth, { paymentId }).expect(403)).body).code).toBe('FORBIDDEN');
    expect(errorOf((await post(`/provider/bookings/${s.id}/payment/reject`, s.admin.auth, { paymentId, reason: 'not_received' }).expect(422)).body).code).toBe('NOT_FOR_CASH');
    const done = PaidJob.parse((await post(`/provider/bookings/${s.id}/payment/confirm`, s.operator.auth, { paymentId }).expect(200)).body);
    expect(done.status).toBe('completed');
    expect(errorOf((await post(`/provider/bookings/${s.id}/payment/confirm`, s.operator.auth, { paymentId }).expect(422)).body).code).toBe('PAYMENT_DECIDED');
  });

  it('PY-07: cash not received — a report to Sernus; the booking stays Finished and no new payment until Sernus acts', async () => {
    const s = await invoiced();
    const paymentId = (await pay(s, { method: 'cash' })).payments[0]!.id;
    const reported = PaymentScreen.parse((await post(`/provider/bookings/${s.id}/payment/not-received`, s.operator.auth, { paymentId, reason: 'less', note: 'Got Rp 100.000' }).expect(200)).body);
    expect(reported).toMatchObject({ canPay: false, payments: [{ status: 'not_received', cashNotReceived: { reason: 'less', note: 'Got Rp 100.000' } }] });
    expect(await statusOf(s)).toBe('finished');
    expect(errorOf((await post(`/bookings/${s.id}/payments`, s.customer.auth, { method: 'cash' }).expect(422)).body).code).toBe('PAYMENT_UNDER_REVIEW');
    const event = await prisma.outboxEvent.findFirstOrThrow({ where: { type: 'CashNotReceived', payload: { path: ['bookingId'], equals: s.id } } });
    expect(event.payload).toMatchObject({ paymentId, reason: 'less', by: s.operator.userId });
    expect(JSON.stringify(event.payload)).not.toContain('Got Rp');
  });

  it('PY-09: no cash on a quote invoice; nothing to pay while the invoice is a draft; a proof that isn’t the customer’s is refused', async () => {
    const s = await invoiced();
    await prisma.invoice.update({ where: { bookingId: s.id }, data: { allowsCash: false } });
    const screen = PaymentScreen.parse((await get(`/bookings/${s.id}/payment`, s.customer.auth).expect(200)).body);
    expect(screen.methods).toEqual(['bank_transfer', 'qris']);
    expect(errorOf((await post(`/bookings/${s.id}/payments`, s.customer.auth, { method: 'cash' }).expect(422)).body)).toMatchObject({ code: 'METHOD_NOT_OFFERED', details: { offered: ['bank_transfer', 'qris'] } });
    expect(errorOf((await post(`/bookings/${s.id}/payments`, s.customer.auth, { method: 'qris' }).expect(422)).body).code).toBe('PROOF_REQUIRED');
    const theirs = await file(s.admin.userId, 'payment_proof');
    expect(errorOf((await post(`/bookings/${s.id}/payments`, s.customer.auth, { method: 'qris', proofMediaId: theirs }).expect(422)).body).code).toBe('INVALID_PROOF');
    expect(await prisma.payment.count({ where: { bookingId: s.id } })).toBe(0);
    await get(`/bookings/${s.id}/payment`, (await account('customer')).auth).expect(404);
    await prisma.invoice.update({ where: { bookingId: s.id }, data: { status: 'draft', revision: 0, issuedAt: null } });
    await get(`/bookings/${s.id}/payment`, s.customer.auth).expect(404);
  });

  it('two payments at once: exactly one is taken', async () => {
    const s = await invoiced();
    const [a, b] = await Promise.all([post(`/bookings/${s.id}/payments`, s.customer.auth, { method: 'cash' }), post(`/bookings/${s.id}/payments`, s.customer.auth, { method: 'cash' })]);
    // The loser saw the open payment (422 PAYMENT_OPEN) or lost on the database's one-open-payment index (409).
    const [won, lost] = [a, b].sort((x, y) => x.status - y.status);
    expect(won!.status).toBe(201);
    expect([409, 422]).toContain(lost!.status);
    expect(await prisma.payment.count({ where: { bookingId: s.id } })).toBe(1);
  });

  it('confirm and reject at once: one wins, the other is told it changed', async () => {
    const s = await invoiced();
    const paymentId = (await transfer(s)).payments[0]!.id;
    const [a, b] = await Promise.all([
      post(`/provider/bookings/${s.id}/payment/confirm`, s.admin.auth, { paymentId }),
      post(`/provider/bookings/${s.id}/payment/reject`, s.owner.auth, { paymentId, reason: 'unreadable' }),
    ]);
    const [won, lost] = [a, b].sort((x, y) => x.status - y.status);
    expect(won!.status).toBe(200);
    expect([409, 422]).toContain(lost!.status);
    const final = await prisma.payment.findUniqueOrThrow({ where: { id: paymentId } });
    expect(await statusOf(s)).toBe(final.status === 'confirmed' ? 'completed' : 'finished');
  });

  it('9.3: completing writes the admin fee entry (Rp 0 while waived), once', async () => {
    const s = await invoiced();
    const paymentId = (await transfer(s)).payments[0]!.id;
    await post(`/provider/bookings/${s.id}/payment/confirm`, s.admin.auth, { paymentId }).expect(200);
    const entries = await prisma.adminFeeEntry.findMany({ where: { bookingId: s.id } });
    const b = await prisma.booking.findUniqueOrThrow({ where: { id: s.id } });
    expect(entries).toEqual([expect.objectContaining({ orgId: s.orgId, amount: b.adminFeeWaived ? 0 : b.adminFee, waived: b.adminFeeWaived })]);
  });

  it('9.3: stuck-payment reminders — scheduled from the send, the submit and a rejection; due ones go to the outbox; confirming clears the provider’s', async () => {
    const s = await invoiced();
    const queue = app.get<Queue>(getQueueToken(QueueName.PaymentTimers));
    const ours = async () => (await queue.getDelayed()).filter((j) => j.data.bookingId === s.id || j.data.paymentId !== undefined);
    const invoice = await prisma.invoice.findUniqueOrThrow({ where: { bookingId: s.id } });
    try {
      await runHandler('InvoiceIssued', 'billing.pay-reminders', s.id);
      const customer = (await queue.getDelayed()).filter((j) => j.data.invoiceId === invoice.id).sort((a, b) => a.data.n - b.data.n);
      expect(customer.map((j) => j.id)).toEqual([1, 2, 3].map((n) => `pay-reminder_${invoice.id}_${invoice.issuedAt!.getTime()}_${n}`));
      expect(customer.map((j) => j.timestamp + j.opts.delay!)).toEqual(customer.map((j) => expect.closeTo(invoice.issuedAt!.getTime() + j.data.n * HOUR, -4)));

      const screen = PaymentScreen.parse((await get(`/provider/bookings/${s.id}/payment`, s.admin.auth).expect(200)).body);
      expect(screen.customerDidntPayOpensAt).toBe(new Date(invoice.issuedAt!.getTime() + 5 * HOUR).toISOString());

      // A due reminder of the running round raises PaymentReminderDue; once a payment waits it does nothing.
      const run = app.get(RunPaymentTimerUseCase);
      const job = { kind: 'customer-reminder' as const, bookingId: s.id, invoiceId: invoice.id, from: invoice.issuedAt!.toISOString(), n: 1 };
      expect(await run.execute(job)).toBe(true);
      const paid = await transfer(s);
      expect(paid.paymentProblemOpensAt).toBe(new Date(Date.parse(paid.payments[0]!.submittedAt) + 3 * HOUR).toISOString());
      expect(await run.execute({ ...job, n: 2 })).toBe(false);
      const due = await prisma.outboxEvent.findMany({ where: { type: 'PaymentReminderDue', payload: { path: ['bookingId'], equals: s.id } } });
      expect(due.map((e) => e.payload)).toEqual([{ invoiceId: invoice.id, bookingId: s.id, orgId: s.orgId, customerId: s.customer.userId, n: 1, amount: s.total }]);

      // The submit schedules the provider's reminders; a rejection starts a new customer round.
      const paymentId = paid.payments[0]!.id;
      await runHandler('PaymentSubmitted', 'billing.confirm-reminders', s.id);
      expect((await queue.getJob(`confirm-reminder_${paymentId}_1`))?.name).toBe('provider-reminder');
      expect(await run.execute({ kind: 'provider-reminder', paymentId, n: 1 })).toBe(true);
      expect((await prisma.outboxEvent.findFirstOrThrow({ where: { type: 'PaymentConfirmReminderDue', payload: { path: ['bookingId'], equals: s.id } } })).payload).toMatchObject({ paymentId, recipients: 'managers', n: 1 });
      const rejected = PaymentScreen.parse((await post(`/provider/bookings/${s.id}/payment/reject`, s.admin.auth, { paymentId, reason: 'unreadable' }).expect(200)).body);
      await runHandler('PaymentRejected', 'billing.pay-reminders-again', s.id);
      const decidedAt = Date.parse(rejected.payments[0]!.decidedAt!);
      expect(rejected.customerDidntPayOpensAt).toBe(new Date(decidedAt + 5 * HOUR).toISOString());
      expect(await queue.getJob(`pay-reminder_${invoice.id}_${decidedAt}_1`)).toBeTruthy();

      // Paying again and confirming clears that payment's reminders.
      const again = (await transfer(s)).payments[0]!.id;
      await runHandler('PaymentSubmitted', 'billing.confirm-reminders', s.id);
      expect(await queue.getJob(`confirm-reminder_${again}_2`)).toBeTruthy();
      await post(`/provider/bookings/${s.id}/payment/confirm`, s.admin.auth, { paymentId: again }).expect(200);
      await runHandler('PaymentConfirmed', 'billing.clear-confirm-reminders', s.id);
      expect(await queue.getJob(`confirm-reminder_${again}_1`)).toBeUndefined();
      expect(await queue.getJob(`confirm-reminder_${again}_2`)).toBeUndefined();
    } finally {
      for (const j of await ours()) if (j.data.bookingId === s.id || (await prisma.payment.count({ where: { id: j.data.paymentId, bookingId: s.id } })) > 0) await j.remove();
    }
  });
});
