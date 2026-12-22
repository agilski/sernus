import { describe, expect, it } from 'vitest';
import { Report, reportReference, type OpenReportInput } from './report.js';

const now = new Date('2027-01-05T03:00:00Z');
const later = (min: number) => new Date(now.getTime() + min * 60_000);
const ids = {
  report: '0190a1b2-0000-7000-8000-000000000001',
  customer: '0190a1b2-0000-7000-8000-000000000002',
  org: '0190a1b2-0000-7000-8000-000000000003',
  booking: '0190a1b2-0000-7000-8000-000000000004',
  member: '0190a1b2-0000-7000-8000-000000000005',
  admin: '0190a1b2-0000-7000-8000-000000000006',
  payment: '0190a1b2-0000-7000-8000-000000000007',
  thread: '0190a1b2-0000-7000-8000-000000000008',
};

const customerReport = (over: Partial<OpenReportInput> = {}) =>
  Report.open({
    id: ids.report,
    reference: 'RPT-2701-0001',
    reporterId: ids.customer,
    side: 'customer',
    subject: { kind: 'booking', bookingId: ids.booking },
    orgId: ids.org,
    customerId: null,
    reason: 'refund_disagreement',
    text: 'The refund does not match the terms',
    now,
    ...over,
  });

const providerReport = () =>
  Report.open({
    id: ids.report,
    reference: 'RPT-2701-0002',
    reporterId: ids.member,
    side: 'provider',
    subject: { kind: 'booking', bookingId: ids.booking },
    orgId: ids.org,
    customerId: ids.customer,
    reason: 'rude_customer',
    text: 'Shouted at the technician',
    now,
  });

const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return (e as { code?: string }).code ?? (e as Error).name;
  }
  return 'none';
};

describe('Report (13.1)', () => {
  it('references are RPT-YYMM-NNNN on the WIB calendar, from 1, 5 digits past 9999', () => {
    expect(reportReference(new Date('2026-12-31T17:30:00Z'), 42)).toBe('RPT-2701-0042');
    expect(reportReference(now, 10_000)).toBe('RPT-2701-10000');
  });

  it('RP-01: a customer reports a booking: Report sent, one open per subject, ReportOpened', () => {
    const r = customerReport();
    const s = r.snapshot();
    expect(s).toMatchObject({ status: 'sent', counterpartAsked: false, version: 0, openKey: `${ids.customer}:booking:${ids.booking}` });
    expect(r.counterpart()).toEqual({ kind: 'provider', id: ids.org });
    expect(r.pullEvents()).toMatchObject([{ type: 'ReportOpened', payload: { reportId: ids.report, reason: 'refund_disagreement', reporterSide: 'customer', orgId: ids.org, bookingId: ids.booking } }]);
  });

  it('only the reasons each form offers; Help reports have no counterpart and no open key', () => {
    expect(code(() => customerReport({ reason: 'wrong_invoice' }))).toBe('REASON_NOT_ALLOWED');
    expect(code(() => customerReport({ reason: 'cash_not_received' }))).toBe('REASON_NOT_ALLOWED');
    expect(code(() => customerReport({ subject: { kind: 'chat', threadId: ids.thread }, reason: 'poor_work' }))).toBe('REASON_NOT_ALLOWED');
    const help = customerReport({ subject: { kind: 'none' }, orgId: null, reason: 'other' });
    expect(help.counterpart()).toBeNull();
    expect(help.snapshot().openKey).toBeNull();
  });

  it('RP-02: a provider reports a job: the customer is the counterpart', () => {
    const r = providerReport();
    expect(r.counterpart()).toEqual({ kind: 'customer', id: ids.customer });
    expect(code(() => Report.open({ ...r.snapshot(), id: ids.report, side: 'provider', subject: { kind: 'none' }, reason: 'other', now }))).toBe('REASON_NOT_ALLOWED');
  });

  it('cash not received: opened from the payment, the customer already in it', () => {
    const r = Report.openCashCase({ id: ids.report, reference: 'RPT-2701-0003', reporterId: ids.member, orgId: ids.org, bookingId: ids.booking, customerId: ids.customer, paymentId: ids.payment, text: 'Customer said they would pay later', now });
    expect(r.snapshot()).toMatchObject({ reason: 'cash_not_received', side: 'provider', counterpartAsked: true, paymentId: ids.payment, status: 'sent' });
    expect(r.isPaymentCase()).toBe(true);
    expect(r.pullEvents()[0]).toMatchObject({ type: 'ReportOpened', payload: { reason: 'cash_not_received' } });
  });

  it('Sernus picks it up (reviewing) and writes to the reporter', () => {
    const r = customerReport();
    r.pullEvents();
    r.review({ now: later(5) });
    expect(r.snapshot()).toMatchObject({ status: 'reviewing', version: 1 });
    r.review({ now: later(6) });
    expect(r.snapshot().version).toBe(1);
    r.message({ thread: 'reporter', now: later(10) });
    expect(r.snapshot().version).toBe(2);
    expect(r.pullEvents()).toMatchObject([{ type: 'ReportMessageSent', payload: { thread: 'reporter', firstAsk: false, reporterId: ids.customer } }]);
  });

  it('asking the counterpart: Waiting, they may reply from then on (not before)', () => {
    const r = customerReport();
    expect(code(() => r.reply({ thread: 'counterpart', now: later(1) }))).toBe('NOT_ASKED');
    r.message({ thread: 'counterpart', now: later(5) });
    expect(r.snapshot()).toMatchObject({ status: 'waiting', counterpartAsked: true });
    expect(r.pullEvents().at(-1)).toMatchObject({ type: 'ReportMessageSent', payload: { thread: 'counterpart', firstAsk: true } });
    r.reply({ thread: 'counterpart', now: later(30) });
    expect(r.snapshot().status).toBe('reviewing');
    const help = customerReport({ subject: { kind: 'none' }, orgId: null, reason: 'other' });
    expect(code(() => help.message({ thread: 'counterpart', now }))).toBe('NO_COUNTERPART');
  });

  it('the reporter replies any time until resolved; the status stays', () => {
    const r = customerReport();
    r.message({ thread: 'counterpart', now: later(1) });
    r.reply({ thread: 'reporter', now: later(2) });
    expect(r.snapshot().status).toBe('waiting');
  });

  it('a refund request asks the provider; a missed date brings it back to Sernus', () => {
    const r = customerReport();
    r.refundRequested({ now: later(1) });
    expect(r.snapshot()).toMatchObject({ status: 'waiting', counterpartAsked: true });
    r.backToSernus({ now: later(2) });
    expect(r.snapshot().status).toBe('reviewing');
    expect(code(() => providerReport().refundRequested({ now }))).toBe('NO_REFUND_REQUEST');
  });

  it('a payment action only on a payment case: the customer is told (ReportPaymentAction)', () => {
    const r = Report.openCashCase({ id: ids.report, reference: 'RPT-2701-0003', reporterId: ids.member, orgId: ids.org, bookingId: ids.booking, customerId: ids.customer, paymentId: ids.payment, text: '', now });
    r.pullEvents();
    r.paymentAction({ action: 'ask_to_pay', now: later(5) });
    expect(r.snapshot()).toMatchObject({ status: 'reviewing', version: 1 });
    expect(r.pullEvents()).toMatchObject([{ type: 'ReportPaymentAction', payload: { action: 'ask_to_pay', customerId: ids.customer } }]);
    expect(code(() => customerReport().paymentAction({ action: 'mark_received', now }))).toBe('NOT_PAYMENT_CASE');
  });

  it('RP-05: resolved with a note: closed for replies, the open key freed, ReportResolved says who was involved', () => {
    const r = customerReport();
    r.message({ thread: 'counterpart', now: later(1) });
    r.pullEvents();
    r.resolve({ by: ids.admin, note: 'Refund paid', now: later(60) });
    expect(r.snapshot()).toMatchObject({ status: 'resolved', resolution: 'Refund paid', resolvedBy: ids.admin, openKey: null });
    expect(r.pullEvents()).toMatchObject([{ type: 'ReportResolved', payload: { counterpartAsked: true, reporterId: ids.customer, orgId: ids.org } }]);
    expect(code(() => r.reply({ thread: 'reporter', now: later(61) }))).toBe('REPORT_RESOLVED');
    expect(code(() => r.message({ thread: 'reporter', now: later(61) }))).toBe('REPORT_RESOLVED');
    expect(code(() => r.resolve({ by: ids.admin, note: 'x', now: later(62) }))).toBe('REPORT_RESOLVED');
  });
});
