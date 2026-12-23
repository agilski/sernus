import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeClock } from '../../../../test/fakes/identity.fakes.js';
import { FakeUnitOfWork } from '../../../../test/fakes/scheduling.fakes.js';
import {
  FakeReportFiles,
  FakeReportReferences,
  FakeSupportBilling,
  FakeSupportBookings,
  FakeSupportChats,
  FakeSupportProviders,
  InMemoryRefundRequests,
  InMemoryReports,
} from '../../../../test/fakes/support.fakes.js';
import { RefundRequest } from '../domain/refund-request.js';
import { ReportsUseCase, type ReportViewer } from './reports.js';

const NOW = new Date('2027-01-05T03:00:00Z');
const DAY = 86_400_000;
const ORG = '0190a1b2-0000-7000-8000-00000000000a';
const OTHER_ORG = '0190a1b2-0000-7000-8000-00000000000b';
const CUSTOMER = '0190a1b2-0000-7000-8000-0000000000c1';
const OWNER = '0190a1b2-0000-7000-8000-0000000000e1';
const OPERATOR = '0190a1b2-0000-7000-8000-0000000000e2';
const BOOKING = '0190a1b2-0000-7000-8000-0000000000b1';
const THREAD = '0190a1b2-0000-7000-8000-0000000000d1';

const customer: ReportViewer = { kind: 'customer', userId: CUSTOMER };
const owner: ReportViewer = { kind: 'staff', userId: OWNER, orgId: ORG, role: 'owner' };
const operator: ReportViewer = { kind: 'staff', userId: OPERATOR, orgId: ORG, role: 'operator' };

describe('ReportsUseCase', () => {
  let reports: InMemoryReports;
  let refunds: InMemoryRefundRequests;
  let bookings: FakeSupportBookings;
  let chats: FakeSupportChats;
  let providers: FakeSupportProviders;
  let billing: FakeSupportBilling;
  let files: FakeReportFiles;
  let clock: FakeClock;
  let useCase: ReportsUseCase;

  beforeEach(() => {
    reports = new InMemoryReports();
    refunds = new InMemoryRefundRequests();
    bookings = new FakeSupportBookings();
    chats = new FakeSupportChats();
    providers = new FakeSupportProviders();
    billing = new FakeSupportBilling();
    files = new FakeReportFiles();
    clock = new FakeClock(NOW);
    bookings.add({ id: BOOKING, orgId: ORG, customerId: CUSTOMER, endedAt: new Date(NOW.getTime() - DAY) });
    chats.threads.set(THREAD, { id: THREAD, customerId: CUSTOMER, orgId: ORG });
    providers.orgs.set(ORG, { name: 'Dingin AC', timeZone: 'Asia/Jakarta' });
    useCase = new ReportsUseCase(reports, refunds, new FakeReportReferences(), bookings, chats, providers, billing, files, new FakeUnitOfWork(), clock);
  });

  const bookingReport = (reason = 'poor_work', mediaIds: string[] = []) =>
    useCase.open(customer, { subject: { kind: 'booking', bookingId: BOOKING }, reason: reason as 'poor_work', text: 'The AC still drips', mediaIds });

  describe('open', () => {
    it('sends a report with its reference and files, and nobody else sees it yet', async () => {
      const view = await bookingReport('poor_work', ['0190a1b2-0000-7000-8000-0000000000f1']);
      expect(view).toMatchObject({ reference: 'RPT-2701-0001', status: 'sent', role: 'reporter', text: 'The AC still drips', canReply: true });
      expect(view.about).toMatchObject({ kind: 'booking', referenceNo: 'SRN-2701-0001', businessName: 'Dingin AC' });
      expect(view.files.map((f) => f.id)).toEqual(['0190a1b2-0000-7000-8000-0000000000f1']);
      expect(reports.events.map((e) => e.type)).toEqual(['ReportOpened']);
      await expect(useCase.get(owner, view.id)).rejects.toThrow('No such report');
    });

    it('one open report per person and subject', async () => {
      await bookingReport();
      await expect(bookingReport('no_show')).rejects.toMatchObject({ code: 'REPORT_OPEN' });
    });

    it('someone else’s booking is not found', async () => {
      bookings.add({ id: BOOKING, orgId: ORG, customerId: OWNER });
      await expect(bookingReport()).rejects.toThrow('No such booking');
    });

    it('a booking can be reported up to 30 days after it ended', async () => {
      bookings.add({ id: BOOKING, orgId: ORG, customerId: CUSTOMER, endedAt: new Date(NOW.getTime() - 30 * DAY) });
      await expect(bookingReport()).resolves.toBeDefined();
    });

    it('past the window it is refused', async () => {
      bookings.add({ id: BOOKING, orgId: ORG, customerId: CUSTOMER, endedAt: new Date(NOW.getTime() - 30 * DAY - 1) });
      await expect(bookingReport()).rejects.toMatchObject({ code: 'REPORT_WINDOW_CLOSED' });
    });

    it('a payment problem opens only once unlocked', async () => {
      billing.set(BOOKING, { paymentProblemOpensAt: new Date(NOW.getTime() + 1) });
      await expect(bookingReport('payment_problem')).rejects.toMatchObject({ code: 'NOT_YET' });
      billing.set(BOOKING, { paymentProblemOpensAt: NOW });
      await expect(bookingReport('payment_problem')).resolves.toMatchObject({ reason: 'payment_problem' });
    });

    it('Help takes up to 3 open reports', async () => {
      for (let i = 0; i < 3; i++) await useCase.open(customer, { subject: { kind: 'none' }, reason: 'other', text: `q${i}`, mediaIds: [] });
      await expect(useCase.open(customer, { subject: { kind: 'none' }, reason: 'other', text: 'q4', mediaIds: [] })).rejects.toMatchObject({ code: 'TOO_MANY_REPORTS' });
    });

    it('counts open Help reports after taking the month’s reference, so two sent at once can’t both pass', async () => {
      const references = new FakeReportReferences();
      const next = vi.spyOn(references, 'next');
      const count = vi.spyOn(reports, 'openHelpCount');
      useCase = new ReportsUseCase(reports, refunds, references, bookings, chats, providers, billing, files, new FakeUnitOfWork(), clock);
      await useCase.open(customer, { subject: { kind: 'none' }, reason: 'other', text: 'q', mediaIds: [] });
      expect(count).toHaveBeenCalledOnce();
      expect(count.mock.invocationCallOrder[0]).toBeGreaterThan(next.mock.invocationCallOrder[0]!);
    });

    it('a chat that isn’t mine is not found', async () => {
      chats.threads.set(THREAD, { id: THREAD, customerId: OWNER, orgId: ORG });
      await expect(useCase.open(customer, { subject: { kind: 'chat', threadId: THREAD }, reason: 'spam', text: 'x', mediaIds: [] })).rejects.toThrow('No such chat');
    });

    it('a file that can’t be used fails the whole report', async () => {
      files.bad.add('0190a1b2-0000-7000-8000-0000000000f9');
      await expect(bookingReport('poor_work', ['0190a1b2-0000-7000-8000-0000000000f9'])).rejects.toMatchObject({ code: 'INVALID_FILE' });
    });

    it('an operator reports only a job they are on', async () => {
      const body = { subject: { kind: 'booking' as const, bookingId: BOOKING }, reason: 'rude_customer' as const, text: 'Shouted', mediaIds: [] };
      await expect(useCase.open(operator, body)).rejects.toThrow('No such booking');
      bookings.onTheJob.add(`${OPERATOR}:${BOOKING}`);
      await expect(useCase.open(operator, body)).resolves.toMatchObject({ role: 'reporter' });
    });

    it('another business’s job is not found', async () => {
      const outsider: ReportViewer = { kind: 'staff', userId: OWNER, orgId: OTHER_ORG, role: 'owner' };
      await expect(useCase.open(outsider, { subject: { kind: 'booking', bookingId: BOOKING }, reason: 'other', text: 'x', mediaIds: [] })).rejects.toThrow('No such booking');
    });

    it('a wrong invoice: the Owner or an Admin, and only a reopenable invoice', async () => {
      const body = { subject: { kind: 'booking' as const, bookingId: BOOKING }, reason: 'wrong_invoice' as const, text: 'Wrong total', mediaIds: [] };
      bookings.onTheJob.add(`${OPERATOR}:${BOOKING}`);
      billing.set(BOOKING, { canReopenInvoice: true });
      await expect(useCase.open(operator, body)).rejects.toThrow('Only the Owner or an Admin');
      billing.set(BOOKING, { canReopenInvoice: false });
      await expect(useCase.open(owner, body)).rejects.toMatchObject({ code: 'INVOICE_NOT_REOPENABLE' });
      billing.set(BOOKING, { canReopenInvoice: true });
      await expect(useCase.open(owner, body)).resolves.toMatchObject({ reason: 'wrong_invoice' });
    });

    it('customer didn’t pay opens only once unlocked', async () => {
      const body = { subject: { kind: 'booking' as const, bookingId: BOOKING }, reason: 'customer_didnt_pay' as const, text: 'x', mediaIds: [] };
      await expect(useCase.open(owner, body)).rejects.toMatchObject({ code: 'NOT_YET' });
      billing.set(BOOKING, { customerDidntPayOpensAt: NOW });
      await expect(useCase.open(owner, body)).resolves.toBeDefined();
    });
  });

  describe('who sees what', () => {
    it('the business’s report: the sender, the Owner and Admins; another operator never', async () => {
      bookings.onTheJob.add(`${OPERATOR}:${BOOKING}`);
      const view = await useCase.open(operator, { subject: { kind: 'booking', bookingId: BOOKING }, reason: 'rude_customer', text: 'x', mediaIds: [] });
      await expect(useCase.get(owner, view.id)).resolves.toMatchObject({ role: 'reporter' });
      const other: ReportViewer = { kind: 'staff', userId: '0190a1b2-0000-7000-8000-0000000000e3', orgId: ORG, role: 'operator' };
      await expect(useCase.get(other, view.id)).rejects.toThrow('No such report');
      expect((await useCase.list(owner)).map((r) => r.id)).toEqual([view.id]);
      expect(await useCase.list(other)).toEqual([]);
    });

    it('the customer a business reported sees nothing until Sernus asks them', async () => {
      bookings.onTheJob.add(`${OPERATOR}:${BOOKING}`);
      const view = await useCase.open(operator, { subject: { kind: 'booking', bookingId: BOOKING }, reason: 'rude_customer', text: 'x', mediaIds: [] });
      await expect(useCase.get(customer, view.id)).rejects.toThrow('No such report');
      expect(await useCase.list(customer)).toEqual([]);
      const r = (await reports.get(view.id))!;
      r.message({ thread: 'counterpart', now: NOW });
      await reports.save(r, 0);
      await expect(useCase.get(customer, view.id)).resolves.toMatchObject({ role: 'counterpart', text: null });
    });

    it('the counterpart sees it once asked, only their own thread and not the reporter’s words', async () => {
      const view = await bookingReport();
      const r = (await reports.get(view.id))!;
      r.message({ thread: 'reporter', now: NOW });
      await reports.save(r, 0, { message: { id: 'm1', reportId: view.id, thread: 'reporter', author: 'sernus', authorId: 'admin', text: 'To customer', createdAt: NOW } });
      await expect(useCase.get(owner, view.id)).rejects.toThrow('No such report');
      r.message({ thread: 'counterpart', now: NOW });
      await reports.save(r, 1, { message: { id: 'm2', reportId: view.id, thread: 'counterpart', author: 'sernus', authorId: 'admin', text: 'To provider', createdAt: NOW } });

      const seen = await useCase.get(owner, view.id);
      expect(seen).toMatchObject({ role: 'counterpart', text: null, files: [], canReply: true });
      expect(seen.messages.map((m) => m.text)).toEqual(['To provider']);
      expect((await useCase.get(customer, view.id)).messages.map((m) => m.text)).toEqual(['To customer']);
      expect((await useCase.list(owner)).map((x) => x.role)).toEqual(['counterpart']);
    });
  });

  describe('reply', () => {
    it('the reporter replies on their thread; after resolving nobody can', async () => {
      const view = await bookingReport();
      const after = await useCase.reply(customer, view.id, { text: 'More photos', mediaIds: ['0190a1b2-0000-7000-8000-0000000000f2'] });
      expect(after.messages).toMatchObject([{ from: 'reporter', text: 'More photos', files: [{ id: '0190a1b2-0000-7000-8000-0000000000f2' }] }]);
      expect(after.status).toBe('sent');
      const r = (await reports.get(view.id))!;
      r.resolve({ by: 'admin', note: 'Done', now: NOW });
      await reports.save(r, r.snapshot().version - 1);
      await expect(useCase.reply(customer, view.id, { text: 'x', mediaIds: [] })).rejects.toMatchObject({ code: 'REPORT_RESOLVED' });
    });
  });

  describe('refund proof', () => {
    const asked = async () => {
      const view = await bookingReport('refund_disagreement');
      const r = (await reports.get(view.id))!;
      r.refundRequested({ now: NOW });
      await reports.save(r, 0);
      await refunds.create(RefundRequest.request({ id: 'rr1', reportId: view.id, bookingId: BOOKING, orgId: ORG, customerId: CUSTOMER, amount: 50_000, payBy: '2027-01-07', timeZone: 'Asia/Jakarta', by: 'admin', now: NOW }));
      return view.id;
    };

    it('the Owner sends the proof: refunded, back with Sernus', async () => {
      const id = await asked();
      const view = await useCase.refundProof({ userId: OWNER, orgId: ORG, role: 'owner' }, id, { proofMediaId: '0190a1b2-0000-7000-8000-0000000000f3' });
      expect(view.refundRequest).toMatchObject({ status: 'refunded', amount: 50_000, proof: { id: '0190a1b2-0000-7000-8000-0000000000f3' } });
      expect(view.status).toBe('reviewing');
      expect(refunds.events.map((e) => e.type)).toContain('RefundRequestPaid');
    });

    it('the reporter or an outsider can’t', async () => {
      const id = await asked();
      await expect(useCase.refundProof({ userId: OWNER, orgId: OTHER_ORG, role: 'owner' }, id, { proofMediaId: '0190a1b2-0000-7000-8000-0000000000f3' })).rejects.toThrow('No such report');
    });

    it('with no request there is nothing to prove', async () => {
      const view = await bookingReport();
      const r = (await reports.get(view.id))!;
      r.message({ thread: 'counterpart', now: NOW });
      await reports.save(r, 0);
      await expect(useCase.refundProof({ userId: OWNER, orgId: ORG, role: 'owner' }, view.id, { proofMediaId: '0190a1b2-0000-7000-8000-0000000000f3' })).rejects.toMatchObject({ code: 'NO_REFUND_REQUEST' });
    });
  });
});
