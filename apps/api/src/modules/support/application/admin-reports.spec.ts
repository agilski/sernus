import { beforeEach, describe, expect, it } from 'vitest';
import { FakeClock } from '../../../../test/fakes/identity.fakes.js';
import { FakeUnitOfWork } from '../../../../test/fakes/scheduling.fakes.js';
import {
  FakeAdminAuditLog,
  FakeReportFiles,
  FakeReportReferences,
  FakeSupportBilling,
  FakeSupportBookings,
  FakeSupportChats,
  FakeSupportProviders,
  FakeSupportTimerQueue,
  InMemoryRefundRequests,
  InMemoryReports,
} from '../../../../test/fakes/support.fakes.js';
import { AdminReportsUseCase, AutomaticReportsUseCase, RefundRequestTimersUseCase, RunSupportTimerUseCase } from './admin-reports.js';
import { ReportsUseCase } from './reports.js';

const NOW = new Date('2027-01-05T03:00:00Z'); // 10:00 WIB
const ADMIN = '0190a1b2-0000-7000-8000-0000000000a1';
const ORG = '0190a1b2-0000-7000-8000-00000000000a';
const CUSTOMER = '0190a1b2-0000-7000-8000-0000000000c1';
const OWNER = '0190a1b2-0000-7000-8000-0000000000e1';
const OPERATOR = '0190a1b2-0000-7000-8000-0000000000e2';
const BOOKING = '0190a1b2-0000-7000-8000-0000000000b1';
const THREAD = '0190a1b2-0000-7000-8000-0000000000d1';
const PROOF = '0190a1b2-0000-7000-8000-0000000000f1';
const PAYMENT = '0190a1b2-0000-7000-8000-000000000091';

describe('Sernus on reports', () => {
  let reports: InMemoryReports;
  let refunds: InMemoryRefundRequests;
  let bookings: FakeSupportBookings;
  let chats: FakeSupportChats;
  let providers: FakeSupportProviders;
  let billing: FakeSupportBilling;
  let files: FakeReportFiles;
  let auditLog: FakeAdminAuditLog;
  let clock: FakeClock;
  let references: FakeReportReferences;
  let mine: ReportsUseCase;
  let admin: AdminReportsUseCase;

  beforeEach(() => {
    reports = new InMemoryReports();
    refunds = new InMemoryRefundRequests();
    bookings = new FakeSupportBookings();
    chats = new FakeSupportChats();
    providers = new FakeSupportProviders();
    billing = new FakeSupportBilling();
    files = new FakeReportFiles();
    auditLog = new FakeAdminAuditLog();
    clock = new FakeClock(NOW);
    references = new FakeReportReferences();
    const uow = new FakeUnitOfWork();
    bookings.add({ id: BOOKING, orgId: ORG, customerId: CUSTOMER });
    providers.orgs.set(ORG, { name: 'Dingin AC', timeZone: 'Asia/Jakarta' });
    mine = new ReportsUseCase(reports, refunds, references, bookings, chats, providers, billing, files, uow, clock);
    admin = new AdminReportsUseCase(reports, refunds, bookings, chats, providers, billing, files, uow, auditLog, clock);
  });

  const customerReport = async (reason: 'poor_work' | 'refund_disagreement' | 'payment_problem' = 'refund_disagreement') =>
    (await mine.open({ kind: 'customer', userId: CUSTOMER }, { subject: { kind: 'booking', bookingId: BOOKING }, reason, text: 'Refund me', mediaIds: [] })).id;

  it('the queue: open oldest first, and a report shows both threads and its version', async () => {
    const id = await customerReport();
    clock.advanceMinutes(5);
    await mine.open({ kind: 'customer', userId: CUSTOMER }, { subject: { kind: 'none' }, reason: 'other', text: 'Help', mediaIds: [] });
    expect((await admin.list({ status: 'open' })).map((r) => r.reference)).toEqual(['RPT-2701-0001', 'RPT-2701-0002']);

    await admin.message(ADMIN, id, { version: 0, to: 'reporter', text: 'Looking', mediaIds: [] });
    const view = await admin.message(ADMIN, id, { version: 1, to: 'counterpart', text: 'Please explain', mediaIds: [] });
    expect(view).toMatchObject({ version: 2, status: 'waiting', counterpartAsked: true, counterpart: { kind: 'provider', id: ORG }, text: 'Refund me' });
    expect(view.messages.map((m) => [m.thread, m.text])).toEqual([['reporter', 'Looking'], ['counterpart', 'Please explain']]);
    expect(reports.audit.map((a) => a.action)).toEqual(['report.reporter_messaged', 'report.counterpart_messaged']);
  });

  it('a stale version is a conflict and nothing is written', async () => {
    const id = await customerReport();
    await admin.review(ADMIN, id, { version: 0 });
    await expect(admin.resolve(ADMIN, id, { version: 0, note: 'Done' })).rejects.toThrow('This report was just updated');
    expect(reports.audit.map((a) => a.action)).toEqual(['report.reviewing']);
  });

  it('reading the chat is logged, with staff names and no customer name', async () => {
    const id = await customerReport();
    chats.threads.set(THREAD, { id: THREAD, customerId: CUSTOMER, orgId: ORG });
    providers.staff.set(OWNER, 'Budi');
    chats.lines.set(THREAD, [
      { id: 'l1', senderRole: 'customer', senderId: CUSTOMER, body: 'Hi', hasPhoto: false, sentAt: NOW },
      { id: 'l2', senderRole: 'owner', senderId: OWNER, body: null, hasPhoto: true, sentAt: NOW },
      { id: 'l3', senderRole: null, senderId: null, body: 'Booking confirmed', hasPhoto: false, sentAt: NOW },
    ]);
    const chat = await admin.chat(ADMIN, id);
    expect(chat.lines.map((l) => [l.from, l.senderName, l.photoCount])).toEqual([['customer', null, 0], ['provider', 'Budi', 1], ['system', null, 0]]);
    expect(auditLog.entries).toMatchObject([{ adminId: ADMIN, action: 'report.chat_read', targetId: id }]);
  });

  describe('refund requests', () => {
    it('asks the provider by a date: Waiting, a message on their thread, once per report', async () => {
      const id = await customerReport();
      const view = await admin.requestRefund(ADMIN, id, { version: 0, amount: 50_000, payBy: '2027-01-07', text: 'Please refund Rp 50.000' });
      expect(view).toMatchObject({ status: 'waiting', counterpartAsked: true, refundRequest: { status: 'requested', amount: 50_000, payBy: '2027-01-07', dueAt: '2027-01-07T17:00:00.000Z' } });
      expect(view.messages).toMatchObject([{ thread: 'counterpart', from: 'sernus', text: 'Please refund Rp 50.000' }]);
      expect(refunds.events.map((e) => e.type)).toEqual(['RefundRequested']);
      await expect(admin.requestRefund(ADMIN, id, { version: view.version, amount: 1, payBy: '2027-01-07', text: 'x' })).rejects.toMatchObject({ code: 'REFUND_REQUESTED' });
    });

    it('not on a provider’s report', async () => {
      bookings.onTheJob.add(`${OPERATOR}:${BOOKING}`);
      const { id } = await mine.open({ kind: 'staff', userId: OPERATOR, orgId: ORG, role: 'operator' }, { subject: { kind: 'booking', bookingId: BOOKING }, reason: 'rude_customer', text: 'x', mediaIds: [] });
      await expect(admin.requestRefund(ADMIN, id, { version: 0, amount: 1000, payBy: '2027-01-07', text: 'x' })).rejects.toMatchObject({ code: 'NO_REFUND_REQUEST' });
    });

    it('timers: reminders still ahead, the miss at the end of the date, and all cleared once paid', async () => {
      const queue = new FakeSupportTimerQueue();
      const timers = new RefundRequestTimersUseCase(refunds, queue, clock);
      const today = await customerReport();
      await admin.requestRefund(ADMIN, today, { version: 0, amount: 1000, payBy: '2027-01-05', text: 'x' });
      const todayId = (await refunds.ofReport(today))!.snapshot().id;
      await timers.requested({ refundRequestId: todayId });
      // 09:00 on 4 Jan and 5 Jan WIB have passed by 10:00 on 5 Jan: only the miss is scheduled.
      expect(queue.jobs).toEqual([{ job: { kind: 'refund-request-due', refundRequestId: todayId }, at: new Date('2027-01-05T17:00:00Z') }]);

      queue.jobs = [];
      await admin.resolve(ADMIN, today, { version: 1, note: 'x' });
      const later = await customerReport();
      await admin.requestRefund(ADMIN, later, { version: 0, amount: 1000, payBy: '2027-01-07', text: 'x' });
      const laterId = (await refunds.ofReport(later))!.snapshot().id;
      await timers.requested({ refundRequestId: laterId });
      expect(queue.jobs.map((j) => j.at.toISOString())).toEqual(['2027-01-06T02:00:00.000Z', '2027-01-07T02:00:00.000Z', '2027-01-07T17:00:00.000Z']);
      await timers.paid({ refundRequestId: laterId });
      expect(queue.removed).toHaveLength(3);
    });

    it('the date passes with no proof: missed, back to Sernus, which pays and records its proof', async () => {
      const id = await customerReport();
      await admin.requestRefund(ADMIN, id, { version: 0, amount: 50_000, payBy: '2027-01-05', text: 'Please refund' });
      const requestId = (await refunds.ofReport(id))!.snapshot().id;
      const run = new RunSupportTimerUseCase(refunds, reports, new FakeUnitOfWork(), clock);
      expect(await run.execute({ kind: 'refund-request-due', refundRequestId: requestId })).toBe(false);
      clock.set(new Date('2027-01-05T17:00:00Z'));
      expect(await run.execute({ kind: 'refund-request-due', refundRequestId: requestId })).toBe(true);
      expect(await run.execute({ kind: 'refund-request-due', refundRequestId: requestId })).toBe(false);
      expect((await admin.list({ status: 'open', missed: true })).map((r) => [r.id, r.status, r.refundStatus])).toEqual([[id, 'reviewing', 'missed']]);

      const version = (await reports.get(id))!.snapshot().version;
      const view = await admin.sernusRefund(ADMIN, id, { version, proofMediaId: PROOF });
      expect(view.refundRequest).toMatchObject({ status: 'sernus_paid', proof: { id: PROOF } });
      expect(reports.audit.at(-1)).toMatchObject({ action: 'report.sernus_refunded', details: { amount: 50_000 } });
    });

    it('Sernus pays only after a miss', async () => {
      const id = await customerReport();
      const { version } = await admin.requestRefund(ADMIN, id, { version: 0, amount: 50_000, payBy: '2027-01-07', text: 'x' });
      await expect(admin.sernusRefund(ADMIN, id, { version, proofMediaId: PROOF })).rejects.toMatchObject({ code: 'REFUND_NOT_MISSED' });
    });

    it('a reminder goes only while still requested', async () => {
      const id = await customerReport();
      await admin.requestRefund(ADMIN, id, { version: 0, amount: 50_000, payBy: '2027-01-07', text: 'x' });
      const requestId = (await refunds.ofReport(id))!.snapshot().id;
      const run = new RunSupportTimerUseCase(refunds, reports, new FakeUnitOfWork(), clock);
      expect(await run.execute({ kind: 'refund-request-reminder', refundRequestId: requestId, n: 1 })).toBe(true);
      await mine.refundProof({ userId: OWNER, orgId: ORG, role: 'owner' }, id, { proofMediaId: PROOF });
      expect(await run.execute({ kind: 'refund-request-reminder', refundRequestId: requestId, n: 2 })).toBe(false);
    });
  });

  describe('payment cases', () => {
    it('a cash Not received opens a case once per payment, the customer already in it', async () => {
      const cash = new AutomaticReportsUseCase(reports, references, new FakeUnitOfWork());
      const input = { paymentId: 'p1', bookingId: BOOKING, orgId: ORG, customerId: CUSTOMER, by: OPERATOR };
      expect(await cash.cashNotReceived(input, NOW)).toBe(true);
      expect(await cash.cashNotReceived(input, NOW)).toBe(false);
      const [summary] = await admin.list({ status: 'open' });
      expect(summary).toMatchObject({ reason: 'cash_not_received', reporterSide: 'provider' });
      expect(await admin.get(summary!.id)).toMatchObject({ counterpartAsked: true, counterpart: { kind: 'customer', id: CUSTOMER } });
    });

    it('Technician didn’t come (8.3) opens the customer’s no-show report, once; Sernus hasn’t asked the business yet', async () => {
      const automatic = new AutomaticReportsUseCase(reports, references, new FakeUnitOfWork());
      const input = { bookingId: BOOKING, orgId: ORG, customerId: CUSTOMER };
      expect(await automatic.technicianDidntCome(input, NOW)).toBe(true);
      expect(await automatic.technicianDidntCome(input, NOW)).toBe(false);
      const [summary] = await admin.list({ status: 'open' });
      expect(summary).toMatchObject({ reason: 'no_show', reporterSide: 'customer', about: { kind: 'booking', bookingId: BOOKING } });
      expect(await admin.get(summary!.id)).toMatchObject({ reporterId: CUSTOMER, counterpartAsked: false, text: '' });
    });

    it('ask to pay by transfer, or mark received, through billing', async () => {
      billing.set(BOOKING, { paymentProblemOpensAt: NOW });
      const id = await customerReport('payment_problem');
      const view = await admin.payment(ADMIN, id, { version: 0, action: 'ask_to_pay', paymentId: null });
      expect(view.payment).toMatchObject({ invoiceStatus: 'issued', amountDue: 100_000 });
      await admin.payment(ADMIN, id, { version: view.version, action: 'mark_received', paymentId: PAYMENT });
      expect(billing.calls).toEqual([
        { action: 'askToPay', bookingId: BOOKING, paymentId: null },
        { action: 'markReceived', bookingId: BOOKING, paymentId: PAYMENT },
      ]);
      expect(reports.events.filter((e) => e.type === 'ReportPaymentAction')).toHaveLength(2);
      expect(reports.audit.map((a) => [a.action, a.details])).toEqual([
        ['report.ask_to_pay', { paymentId: null }],
        ['report.mark_received', { paymentId: PAYMENT }],
      ]);
    });

    it('a stale version never reaches billing', async () => {
      billing.set(BOOKING, { paymentProblemOpensAt: NOW });
      const id = await customerReport('payment_problem');
      await admin.review(ADMIN, id, { version: 0 });
      await expect(admin.payment(ADMIN, id, { version: 0, action: 'ask_to_pay', paymentId: null })).rejects.toThrow('This report was just updated');
      expect(billing.calls).toEqual([]);
    });

    it('not on another kind of report', async () => {
      const id = await customerReport('poor_work');
      await expect(admin.payment(ADMIN, id, { version: 0, action: 'mark_received', paymentId: PAYMENT })).rejects.toMatchObject({ code: 'NOT_PAYMENT_CASE' });
      expect(billing.calls).toEqual([]);
    });
  });

  it('reopens the invoice only from a wrong invoice report', async () => {
    billing.set(BOOKING, { canReopenInvoice: true });
    const { id } = await mine.open({ kind: 'staff', userId: OWNER, orgId: ORG, role: 'owner' }, { subject: { kind: 'booking', bookingId: BOOKING }, reason: 'wrong_invoice', text: 'Wrong total', mediaIds: [] });
    await admin.reopenInvoice(ADMIN, id, { version: 0 });
    expect(billing.calls).toEqual([{ action: 'reopenInvoice', bookingId: BOOKING }]);
    const other = await customerReport('poor_work');
    await expect(admin.reopenInvoice(ADMIN, other, { version: 0 })).rejects.toMatchObject({ code: 'NOT_WRONG_INVOICE' });
  });

  it('resolves with a note; the subject can be reported again', async () => {
    const id = await customerReport();
    const view = await admin.resolve(ADMIN, id, { version: 0, note: 'Refunded in full' });
    expect(view).toMatchObject({ status: 'resolved', resolution: 'Refunded in full' });
    expect(reports.events.map((e) => e.type)).toContain('ReportResolved');
    await expect(customerReport()).resolves.toBeDefined();
  });
});
