import { describe, expect, it } from 'vitest';
import { CancelledWithRefund, CancelWithRefundRequest, RecordRefundRequest, REFUND_DUE_DAYS, refundDueBy, refundReminderTimes, RefundView, RefundErrorCode } from './refund.js';

const ID = '01930000-0000-7000-8000-000000000001';
const AT = '2026-12-22T03:00:00.000Z';

describe('cancel after the deposit and refunds (12.5)', () => {
  it('the customer asked: a full, partial or no refund, with a reason the customer sees', () => {
    for (const refund of [{ kind: 'full' }, { kind: 'partial', amount: 150_000 }, { kind: 'none' }]) {
      expect(CancelWithRefundRequest.parse({ version: 4, askedBy: 'customer', refund, reason: 'Moved the event' })).toMatchObject({ askedBy: 'customer', refund });
    }
    expect(() => CancelWithRefundRequest.parse({ version: 4, askedBy: 'customer', refund: { kind: 'partial', amount: 0 }, reason: 'x' })).toThrow();
    expect(() => CancelWithRefundRequest.parse({ version: 4, askedBy: 'customer', refund: { kind: 'partial', amount: 1.5 }, reason: 'x' })).toThrow();
    expect(() => CancelWithRefundRequest.parse({ version: 4, askedBy: 'customer', reason: 'x' })).toThrow();
    expect(() => CancelWithRefundRequest.parse({ version: 4, askedBy: 'customer', refund: { kind: 'full' }, reason: '  ' })).toThrow();
  });

  it('the provider asked: always a full refund, so no refund choice is sent', () => {
    expect(CancelWithRefundRequest.parse({ version: 4, askedBy: 'provider', reason: 'Our team is sick' })).toEqual({ version: 4, askedBy: 'provider', reason: 'Our team is sick' });
    expect(() => CancelWithRefundRequest.parse({ version: 4, askedBy: 'provider', refund: { kind: 'none' }, reason: 'x' })).toThrow();
  });

  it('the refund is due 3 days after the cancel, with reminders 1, 2 and 3 days after it', () => {
    const at = new Date(AT);
    expect(REFUND_DUE_DAYS).toBe(3);
    expect(refundDueBy(at).toISOString()).toBe('2026-12-25T03:00:00.000Z');
    expect(refundReminderTimes(at).map((d) => d.toISOString())).toEqual(['2026-12-23T03:00:00.000Z', '2026-12-24T03:00:00.000Z', '2026-12-25T03:00:00.000Z']);
  });

  it('the refund proof is an uploaded payment_proof', () => {
    expect(RecordRefundRequest.parse({ proofMediaId: ID })).toEqual({ proofMediaId: ID });
    expect(() => RecordRefundRequest.parse({})).toThrow();
  });

  it('the refund screen: none, due (by when) or refunded (with the proof)', () => {
    const due = { bookingId: ID, status: 'due', amount: 150_000, deposit: 300_000, askedBy: 'customer', reason: 'Moved the event', cancelledAt: AT, dueBy: AT, proof: null, refundedAt: null };
    expect(RefundView.parse(due)).toEqual(due);
    const done = { ...due, status: 'refunded', dueBy: null, proof: { id: ID, status: 'ready', url: 'https://x', thumbnailUrl: null, urlExpiresAt: AT }, refundedAt: AT };
    expect(RefundView.parse(done)).toEqual(done);
    expect(RefundView.parse({ ...due, status: 'none', amount: 0, dueBy: null })).toMatchObject({ status: 'none' });
    expect(() => RefundView.parse({ ...due, status: 'paid' })).toThrow();
    expect(CancelledWithRefund.parse({ id: ID, status: 'cancelled', version: 6, operatorMemberId: null, refund: due })).toMatchObject({ status: 'cancelled', refund: { status: 'due' } });
  });

  it('error codes the apps translate', () => {
    expect(RefundErrorCode.options).toEqual(['DEPOSIT_NOT_PAID', 'REFUND_TOO_LARGE', 'REFUND_DONE', 'INVOICE_BELOW_DEPOSIT']);
  });
});
