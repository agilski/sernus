import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import { AdminReportChat, AdminReportSummary, AdminReportView, ApiError, AuthSession, CustomerBooking, InvoiceView, PaymentScreen, ProviderBusiness, ReportSummary, ReportView } from '@sernus/contracts';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { CreateAdminUseCase } from '../src/modules/identity/application/create-admin.use-case.js';
import { USER_ACCOUNT_REPOSITORY, type UserAccountRepository } from '../src/modules/identity/application/ports/user-account.repository.js';
import { SessionIssuer } from '../src/modules/identity/application/session-issuer.js';
import { STORAGE } from '../src/modules/media/application/ports/storage.port.js';
import { RunSupportTimerUseCase } from '../src/modules/support/application/admin-reports.js';
import { newId } from '../src/shared/domain/id.js';
import { addDays, localDate } from '../src/shared/domain/zoned-time.js';
import { OutboxHandlers } from '../src/shared/infrastructure/outbox/outbox-handlers.js';
import { PrismaService } from '../src/shared/infrastructure/prisma/prisma.service.js';
import { aUser } from './builders/user.builder.js';
import { FakeStorage } from './fakes/media.fakes.js';

// Requires Postgres (migrated) and Redis from `pnpm infra:up`. A booking is Finished and invoiced as in
// payment.e2e-spec (its start moved to just under 2 hours from now), then reported.

const errorOf = (body: unknown) => ApiError.parse(body).error;
const ZONE = 'Asia/Jakarta';
const PIN = { lat: -6.241, lng: 106.992 };
const HOUR = 3_600_000;
const PASSWORD = 'a-long-admin-pass';

describe('Reports and disputes (e2e, roadmap 13.1)', () => {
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

  const sernus = async () => {
    const email = `admin.${Date.now()}.${Math.floor(Math.random() * 1e6)}@sernus.id`;
    const { adminId } = await app.get(CreateAdminUseCase).execute({ email, name: 'Support', password: PASSWORD });
    const session = AuthSession.parse((await http().post('/auth/admin/log-in').send({ email, password: PASSWORD }).expect(200)).body);
    return { userId: adminId, auth: `Bearer ${session.accessToken}` };
  };

  const member = async (orgId: string, role: 'admin' | 'operator') => {
    const who = await account('staff');
    const id = newId();
    await prisma.providerMember.create({ data: { id, orgId, userId: who.userId, role, joinedAt: new Date() } });
    return { ...who, memberId: id };
  };

  const post = (path: string, auth: string, body: Record<string, unknown> = {}) => http().post(path).set('authorization', auth).set('idempotency-key', newId()).send(body);
  const get = (path: string, auth: string) => http().get(path).set('authorization', auth);

  const file = async (ownerId: string, purpose: 'work_evidence' | 'payment_proof' | 'report_file') => {
    const id = newId();
    await prisma.mediaFile.create({
      data: { id, ownerId, purpose, status: 'ready', contentType: 'image/jpeg', size: 1000, objectKey: `media/${id}/full.jpg`, createdAt: new Date(), confirmedAt: new Date(), readyAt: new Date() },
    });
    return id;
  };

  /** Runs one outbox handler on this booking's committed events of `type`, twice (delivery is at least once). */
  const runHandler = async (type: string, handler: string, bookingId: string) => {
    const fn = app.get(OutboxHandlers).get(type, handler)!;
    const rows = await prisma.outboxEvent.findMany({ where: { type, payload: { path: ['bookingId'], equals: bookingId } }, orderBy: { id: 'asc' } });
    for (const row of [...rows, ...rows]) await fn({ eventId: row.id, type: row.type, payload: row.payload, occurredAt: row.occurredAt.toISOString() });
  };

  /** A live business with an Admin and two Operators, and a booking Booked with `operator`, starting in 3 days. */
  const booked = async () => {
    const owner = await account('staff');
    const { id: orgId } = ProviderBusiness.parse((await http().post('/provider/business').set('authorization', owner.auth).expect(201)).body);
    const now = new Date();
    const ac = await prisma.category.findFirstOrThrow({ where: { slug: 'ac' } });
    const bekasi = await prisma.area.findFirstOrThrow({ where: { slug: 'bekasi' } });
    await prisma.providerOrg.update({
      where: { id: orgId },
      data: { name: `Report ${orgId.slice(-6)}`, status: 'live', submittedAt: now, approvedAt: now, categoryId: ac.id, address: 'Jl. Ahmad Yani 1, Bekasi', lat: -6.24, lng: 106.99, areas: { create: [{ areaId: bekasi.id }] } },
    });
    await prisma.providerPaymentMethod.create({ data: { id: newId(), orgId, kind: 'bank', bank: 'bca', accountNumber: '1234567890', accountHolder: 'AC Teknik Jaya', isMain: true, createdAt: now } });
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
    const booking = CustomerBooking.parse((await post('/bookings', customer.auth, { services: [{ serviceId }], start: at(day(3), '10:00'), address: { address: 'Jl. Melati 12, Bekasi', ...PIN } }).expect(201)).body);
    const id = booking.id;
    await post(`/provider/bookings/${id}/confirm`, admin.auth, { version: 0, memberId: operator.memberId }).expect(200);
    return { orgId, owner, admin, operator, other, customer, id };
  };

  /** As `booked`, then Finished by `operator` with its invoice sent (Rp 150.000). */
  const invoiced = async () => {
    const s = await booked();
    const { id, operator, admin } = s;
    await prisma.booking.update({ where: { id }, data: { scheduledAt: new Date(Date.now() + 2 * HOUR - 60_000), endsAt: new Date(Date.now() + 3 * HOUR) } });
    const point = { clientPointId: 'p0', lat: PIN.lat + 0.01, lng: PIN.lng, accuracy: 10, recordedAt: new Date().toISOString() };
    await post(`/provider/jobs/${id}/start-trip`, operator.auth, { version: 1, point }).expect(200);
    await post(`/provider/jobs/${id}/start`, operator.auth, { version: 2 }).expect(200);
    await runHandler('BookingStatusChanged', 'tracking.end-trip', id);
    await post(`/provider/jobs/${id}/evidence/photos`, operator.auth, { mediaId: await file(operator.userId, 'work_evidence') }).expect(200);
    await post(`/provider/jobs/${id}/finish`, operator.auth, { version: 3 }).expect(200);
    await post(`/provider/bookings/${id}/invoice/send`, admin.auth, { version: 0 }).expect(200);
    return s;
  };

  type Setup = Awaited<ReturnType<typeof invoiced>>;
  const report = async (s: Setup, reason: string, mediaIds: string[] = []) =>
    ReportView.parse((await post('/reports', s.customer.auth, { subject: { kind: 'booking', bookingId: s.id }, reason, text: 'The AC still drips', mediaIds }).expect(201)).body);
  const adminView = async (auth: string, id: string) => AdminReportView.parse((await get(`/admin/reports/${id}`, auth).expect(200)).body);
  const act = async (auth: string, id: string, what: string, body: Record<string, unknown>) => AdminReportView.parse((await post(`/admin/reports/${id}/${what}`, auth, body).expect(200)).body);

  it('RP-01/02/03: a customer reports, Sernus asks the business for a refund, the Owner sends proof, Sernus resolves', async () => {
    const s = await invoiced();
    const admin = await sernus();
    const photo = await file(s.customer.userId, 'report_file');
    const sent = await report(s, 'refund_disagreement', [photo]);
    expect(sent).toMatchObject({ status: 'sent', role: 'reporter', about: { kind: 'booking', bookingId: s.id }, files: [{ id: photo }], canReply: true });
    expect(sent.reference).toMatch(/^RPT-\d{4}-\d{4,5}$/);

    // One open report per subject; the business doesn't see it yet; nor does its photo.
    expect(errorOf((await post('/reports', s.customer.auth, { subject: { kind: 'booking', bookingId: s.id }, reason: 'poor_work', text: 'x' }).expect(422)).body)).toMatchObject({ code: 'REPORT_OPEN', details: { reportId: sent.id } });
    await get(`/provider/reports/${sent.id}`, s.owner.auth).expect(404);
    await get(`/media/${photo}`, s.owner.auth).expect(404);
    await get(`/media/${photo}`, admin.auth).expect(200);

    // The detail, not the open queue: that one is oldest first and capped at 200, and the local database keeps every earlier run's open reports.
    const view = await adminView(admin.auth, sent.id);
    expect(view).toMatchObject({ reporterSide: 'customer', status: 'sent', about: { referenceNo: expect.stringMatching(/^SRN-/) } });

    await act(admin.auth, sent.id, 'review', { version: 0 });
    const asked = await act(admin.auth, sent.id, 'refund-request', { version: 1, amount: 50_000, payBy: day(2), text: 'Please refund Rp 50.000 for the drip.' });
    expect(asked).toMatchObject({ status: 'waiting', counterpartAsked: true, refundRequest: { status: 'requested', amount: 50_000, payBy: day(2) } });

    // The Owner sees their own thread (Sernus's ask), not the customer's words or photo; an operator sees nothing.
    const theirs = ReportView.parse((await get(`/provider/reports/${sent.id}`, s.owner.auth).expect(200)).body);
    expect(theirs).toMatchObject({ role: 'counterpart', text: null, files: [], messages: [{ from: 'sernus', text: 'Please refund Rp 50.000 for the drip.' }] });
    expect(ReportSummary.array().parse((await get('/provider/reports', s.admin.auth).expect(200)).body).map((r) => r.id)).toContain(sent.id);
    await get(`/provider/reports/${sent.id}`, s.operator.auth).expect(404);
    expect(errorOf((await post(`/provider/reports/${sent.id}/refund/proof`, s.operator.auth, { proofMediaId: await file(s.operator.userId, 'payment_proof') }).expect(404)).body).code).toBe('NOT_FOUND');

    const proof = await file(s.owner.userId, 'payment_proof');
    const refunded = ReportView.parse((await post(`/provider/reports/${sent.id}/refund/proof`, s.owner.auth, { proofMediaId: proof }).expect(200)).body);
    expect(refunded.refundRequest).toMatchObject({ status: 'refunded', proof: { id: proof } });
    const mine = ReportView.parse((await get(`/reports/${sent.id}`, s.customer.auth).expect(200)).body);
    expect(mine).toMatchObject({ status: 'reviewing', messages: [], refundRequest: { status: 'refunded', proof: { id: proof } } });
    await get(`/media/${proof}`, s.customer.auth).expect(200);

    const version = (await adminView(admin.auth, sent.id)).version;
    const resolved = await act(admin.auth, sent.id, 'resolve', { version, note: 'Refunded Rp 50.000.' });
    expect(resolved).toMatchObject({ status: 'resolved', resolution: 'Refunded Rp 50.000.' });
    expect(errorOf((await post(`/reports/${sent.id}/replies`, s.customer.auth, { text: 'Thanks' }).expect(422)).body).code).toBe('REPORT_RESOLVED');
    // Resolved frees the subject.
    await report(s, 'poor_work');

    const log = await prisma.adminAuditEntry.findMany({ where: { adminId: admin.userId }, orderBy: [{ at: 'asc' }, { id: 'asc' }] });
    expect(log.map((e) => e.action).filter((a) => a.startsWith('report.'))).toEqual(['report.reviewing', 'report.refund_requested', 'report.resolved']);
    const events = await prisma.outboxEvent.findMany({ where: { payload: { path: ['reportId'], equals: sent.id } }, orderBy: { id: 'asc' } });
    expect(events.map((e) => e.type)).toEqual(['ReportOpened', 'RefundRequested', 'RefundRequestPaid', 'ReportResolved']);
    expect(JSON.stringify(events.map((e) => e.payload))).not.toContain('drip');
  });

  it('RP-04: no proof by the date: back to Sernus, which refunds itself with its own proof', async () => {
    const s = await invoiced();
    const admin = await sernus();
    const sent = await report(s, 'refund_disagreement');
    await act(admin.auth, sent.id, 'refund-request', { version: 0, amount: 150_000, payBy: day(0), text: 'Please refund in full today.' });
    const requestRow = await prisma.reportRefund.findUniqueOrThrow({ where: { reportId: sent.id } });
    expect(errorOf((await post(`/admin/reports/${sent.id}/sernus-refund`, admin.auth, { version: 1, proofMediaId: await file(admin.userId, 'payment_proof') }).expect(422)).body).code).toBe('REFUND_NOT_MISSED');

    // The worker's due job, once the date is over.
    const run = app.get(RunSupportTimerUseCase);
    expect(await run.execute({ kind: 'refund-request-due', refundRequestId: requestRow.id })).toBe(false);
    await prisma.reportRefund.update({ where: { id: requestRow.id }, data: { dueAt: new Date(Date.now() - 1000) } });
    expect(await run.execute({ kind: 'refund-request-due', refundRequestId: requestRow.id })).toBe(true);
    expect(await run.execute({ kind: 'refund-request-due', refundRequestId: requestRow.id })).toBe(false);

    const missed = AdminReportSummary.array().parse((await get('/admin/reports?missed=true', admin.auth).expect(200)).body);
    expect(missed.find((r) => r.id === sent.id)).toMatchObject({ status: 'reviewing', refundStatus: 'missed' });
    const proof = await file(admin.userId, 'payment_proof');
    const view = await adminView(admin.auth, sent.id);
    const paid = await act(admin.auth, sent.id, 'sernus-refund', { version: view.version, proofMediaId: proof });
    expect(paid.refundRequest).toMatchObject({ status: 'sernus_paid', proof: { id: proof } });
    expect((await prisma.outboxEvent.findFirstOrThrow({ where: { type: 'RefundRequestPaid', payload: { path: ['reportId'], equals: sent.id } } })).payload).toMatchObject({ byProvider: false, amount: 150_000 });
  });

  it('RP-07: cash not received opens a case by itself; Sernus asks the customer to pay by transfer, then marks it received', async () => {
    const s = await invoiced();
    const admin = await sernus();
    const paymentId = PaymentScreen.parse((await post(`/bookings/${s.id}/payments`, s.customer.auth, { method: 'cash' }).expect(201)).body).payments[0]!.id;
    await post(`/provider/bookings/${s.id}/payment/not-received`, s.operator.auth, { paymentId, reason: 'none' }).expect(200);
    await runHandler('CashNotReceived', 'support.cash-case', s.id);
    const cases = await prisma.report.findMany({ where: { paymentId } });
    expect(cases).toHaveLength(1);
    const id = cases[0]!.id;
    expect(await adminView(admin.auth, id)).toMatchObject({ reason: 'cash_not_received', reporterId: s.operator.userId, counterpartAsked: true, payment: { invoiceStatus: 'issued', payments: [{ id: paymentId, status: 'not_received' }] } });
    // The customer is in it from the start; the operator who reported sees it as theirs.
    expect(ReportView.parse((await get(`/reports/${id}`, s.customer.auth).expect(200)).body).role).toBe('counterpart');
    expect(ReportView.parse((await get(`/provider/reports/${id}`, s.operator.auth).expect(200)).body).role).toBe('reporter');

    // Sernus acts only on the payment it looked at: none open is not what it saw.
    await post(`/admin/reports/${id}/payment`, admin.auth, { version: 0, action: 'ask_to_pay', paymentId: null }).expect(409);
    const asked = await act(admin.auth, id, 'payment', { version: 0, action: 'ask_to_pay', paymentId });
    expect(asked.payment?.payments[0]).toMatchObject({ status: 'voided' });
    const screen = PaymentScreen.parse((await get(`/bookings/${s.id}/payment`, s.customer.auth).expect(200)).body);
    // Cash is off; this business offers bank transfer only (no QR code set up).
    expect(screen).toMatchObject({ canPay: true, methods: ['bank_transfer'] });
    const transfer = PaymentScreen.parse((await post(`/bookings/${s.id}/payments`, s.customer.auth, { method: 'bank_transfer', proofMediaId: await file(s.customer.userId, 'payment_proof') }).expect(201)).body);
    expect(transfer.payments[0]).toMatchObject({ status: 'pending' });

    await post(`/admin/reports/${id}/payment`, admin.auth, { version: asked.version, action: 'mark_received', paymentId }).expect(409);
    await act(admin.auth, id, 'payment', { version: asked.version, action: 'mark_received', paymentId: transfer.payments[0]!.id });
    expect((await prisma.booking.findUniqueOrThrow({ where: { id: s.id } })).status).toBe('completed');
    expect(await prisma.adminFeeEntry.count({ where: { bookingId: s.id } })).toBe(1);
  });

  it('a wrong invoice: the Owner reports it, Sernus reopens it once; the customer can’t pay a draft', async () => {
    const s = await invoiced();
    const admin = await sernus();
    const body = { subject: { kind: 'booking', bookingId: s.id }, reason: 'wrong_invoice', text: 'Total should be Rp 120.000' };
    expect(errorOf((await post('/provider/reports', s.operator.auth, body).expect(403)).body).code).toBe('FORBIDDEN');
    const sent = ReportView.parse((await post('/provider/reports', s.owner.auth, body).expect(201)).body);
    expect(errorOf((await post(`/admin/reports/${(await report(s, 'poor_work')).id}/reopen-invoice`, admin.auth, { version: 0 }).expect(422)).body).code).toBe('NOT_WRONG_INVOICE');
    await act(admin.auth, sent.id, 'reopen-invoice', { version: 0 });
    expect((await prisma.invoice.findUniqueOrThrow({ where: { bookingId: s.id } })).status).toBe('draft');
    await get(`/bookings/${s.id}/payment`, s.customer.auth).expect(404);
    // Sent again as revision 2; it can't be reopened a second time.
    const again = InvoiceView.parse((await post(`/provider/bookings/${s.id}/invoice/send`, s.admin.auth, { version: (await prisma.invoice.findUniqueOrThrow({ where: { bookingId: s.id } })).version }).expect(200)).body);
    expect(again.status).toBe('issued');
    expect(errorOf((await post(`/admin/reports/${sent.id}/reopen-invoice`, admin.auth, { version: 1 }).expect(422)).body).code).toBe('INVOICE_NOT_REOPENABLE');
  });

  it('who may: an operator not on the job, other customers, customer tokens on admin routes; a stale version is 409', async () => {
    const s = await invoiced();
    const admin = await sernus();
    const job = { subject: { kind: 'booking', bookingId: s.id }, reason: 'rude_customer', text: 'Shouted at me' };
    expect(errorOf((await post('/provider/reports', s.other.auth, job).expect(404)).body).code).toBe('NOT_FOUND');
    const fromOperator = ReportView.parse((await post('/provider/reports', s.operator.auth, job).expect(201)).body);
    await get(`/provider/reports/${fromOperator.id}`, s.owner.auth).expect(200);
    await get(`/provider/reports/${fromOperator.id}`, s.other.auth).expect(404);
    await get(`/reports/${fromOperator.id}`, s.customer.auth).expect(404);
    const stranger = await account('customer');
    await post('/reports', stranger.auth, { subject: { kind: 'booking', bookingId: s.id }, reason: 'poor_work', text: 'x' }).expect(404);
    await get('/admin/reports', s.customer.auth).expect(403);

    const [a, b] = await Promise.all([post(`/admin/reports/${fromOperator.id}/review`, admin.auth, { version: 0 }), post(`/admin/reports/${fromOperator.id}/resolve`, admin.auth, { version: 0, note: 'Warned the customer.' })]);
    const [won, lost] = [a, b].sort((x, y) => x.status - y.status);
    expect(won!.status).toBe(200);
    expect(lost!.status).toBe(409);
  });

  it('Technician didn’t come (8.3) opens the customer’s no-show report by itself, once', async () => {
    const s = await booked();
    await prisma.booking.update({ where: { id: s.id }, data: { scheduledAt: new Date(Date.now() - 61 * 60_000), endsAt: new Date(Date.now() + HOUR) } });
    await post(`/bookings/${s.id}/technician-didnt-come`, s.customer.auth, { version: 1 }).expect(200);
    const month = (await prisma.reportCounter.findMany()).map((c) => [c.month, c.last]);
    await runHandler('BookingStatusChanged', 'support.technician-didnt-come', s.id);
    const reports = await prisma.report.findMany({ where: { bookingId: s.id } });
    expect(reports).toEqual([expect.objectContaining({ reporterId: s.customer.userId, reporterSide: 'customer', reason: 'no_show', status: 'sent', counterpartAsked: false })]);
    // The retry rolled back: one number used.
    const after = new Map((await prisma.reportCounter.findMany()).map((c) => [c.month, c.last]));
    expect([...after].reduce((n, [m, last]) => n + last - (new Map(month as [string, number][]).get(m) ?? 0), 0)).toBe(1);
    const mine = ReportSummary.array().parse((await get('/reports', s.customer.auth).expect(200)).body);
    expect(mine.find((r) => r.id === reports[0]!.id)).toMatchObject({ reason: 'no_show', role: 'reporter' });
  });

  it('Sernus reads the booking’s chat inside a report, and that is logged', async () => {
    const s = await invoiced();
    const admin = await sernus();
    // What the worker does on Booked: the chat opens with a booking card.
    await runHandler('BookingStatusChanged', 'messaging.booking-lines', s.id);
    const sent = await report(s, 'poor_work');
    const chat = AdminReportChat.parse((await get(`/admin/reports/${sent.id}/chat`, admin.auth).expect(200)).body);
    expect(chat.threadId).not.toBeNull();
    expect(chat.lines.length).toBeGreaterThan(0);
    expect(await prisma.adminAuditEntry.count({ where: { adminId: admin.userId, action: 'report.chat_read', targetId: sent.id } })).toBe(1);
  });
});
