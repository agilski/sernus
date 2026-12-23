import { describe, expect, it } from 'vitest';
import { AdminPaymentAction, AdminRefundRequest, AdminReportFilter, OpenReportRequest, REPORT_REASONS, ReportReference, ReportSubject } from './support.js';

const id = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';

describe('reports (13.1)', () => {
  it('references are RPT-YYMM-NNNN, five digits past 9999', () => {
    expect(ReportReference.safeParse('RPT-2611-0042').success).toBe(true);
    expect(ReportReference.safeParse('RPT-2611-10000').success).toBe(true);
    expect(ReportReference.safeParse('SRN-2611-0042').success).toBe(false);
  });

  it('a report names its subject; Help has none', () => {
    expect(ReportSubject.safeParse({ kind: 'booking', bookingId: id }).success).toBe(true);
    expect(ReportSubject.safeParse({ kind: 'none' }).success).toBe(true);
    expect(ReportSubject.safeParse({ kind: 'booking' }).success).toBe(false);
  });

  it('the form trims the text, takes up to 5 files and never cash not received', () => {
    const ok = OpenReportRequest.parse({ subject: { kind: 'none' }, reason: 'other', text: '  help  ' });
    expect(ok).toEqual({ subject: { kind: 'none' }, reason: 'other', text: 'help', mediaIds: [] });
    expect(OpenReportRequest.safeParse({ subject: { kind: 'none' }, reason: 'other', text: '   ' }).success).toBe(false);
    expect(OpenReportRequest.safeParse({ subject: { kind: 'none' }, reason: 'other', text: 'x', mediaIds: Array(6).fill(id) }).success).toBe(false);
    expect(OpenReportRequest.safeParse({ subject: { kind: 'none' }, reason: 'cash_not_received', text: 'x' }).success).toBe(false);
  });

  it('each side and subject has its own reasons', () => {
    expect(REPORT_REASONS.customer.chat).toContain('pay_outside');
    expect(REPORT_REASONS.provider.booking).toContain('wrong_invoice');
    expect(REPORT_REASONS.provider.chat).toBeUndefined();
  });

  it('Sernus actions name the version they saw', () => {
    expect(AdminRefundRequest.safeParse({ version: 2, amount: 1000, payBy: '2027-01-10', text: 'Please refund' }).success).toBe(true);
    expect(AdminRefundRequest.safeParse({ version: 2, amount: 0, payBy: '2027-01-10', text: 'x' }).success).toBe(false);
    expect(AdminPaymentAction.safeParse({ action: 'mark_received' }).success).toBe(false);
    expect(AdminPaymentAction.safeParse({ version: 1, action: 'mark_received' }).success).toBe(false);
    expect(AdminPaymentAction.safeParse({ version: 1, action: 'ask_to_pay', paymentId: null }).success).toBe(true);
  });

  it('the admin list is open by default and reads missed=false as false', () => {
    expect(AdminReportFilter.parse({})).toEqual({ status: 'open' });
    expect(AdminReportFilter.parse({ missed: 'false' }).missed).toBe(false);
    expect(AdminReportFilter.parse({ missed: 'true' }).missed).toBe(true);
  });
});
