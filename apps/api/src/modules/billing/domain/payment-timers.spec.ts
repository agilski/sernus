import { describe, expect, it } from 'vitest';
import type { PaymentProps } from './payment.js';
import { customerReminderDue, payClockStart, providerReminderDue, type ClockInvoice } from './payment-timers.js';

const SENT = new Date('2026-12-22T03:00:00Z');
const h = (n: number) => new Date(SENT.getTime() + n * 3_600_000);
const ids = { invoiceId: '0190a000-0000-7000-8000-0000000000f1', bookingId: '0190a000-0000-7000-8000-0000000000b1', orgId: '0190a000-0000-7000-8000-0000000000c1', customerId: '0190a000-0000-7000-8000-0000000000d1' };
const invoice: ClockInvoice = { id: ids.invoiceId, bookingId: ids.bookingId, orgId: ids.orgId, customerId: ids.customerId, status: 'issued', issuedAt: SENT, total: 250_000 };

const payment = (over: Partial<PaymentProps>): PaymentProps => ({
  id: '0190a000-0000-7000-8000-0000000000e1',
  purpose: 'invoice',
  invoiceId: ids.invoiceId,
  bookingId: ids.bookingId,
  orgId: ids.orgId,
  customerId: ids.customerId,
  method: 'bank_transfer',
  amount: 250_000,
  proofMediaId: '0190a000-0000-7000-8000-0000000000e2',
  status: 'pending',
  submittedAt: h(0.5),
  decidedAt: null,
  decidedBy: null,
  rejection: null,
  cashNotReceived: null,
  ...over,
});
const rejectedAt = (at: Date) => payment({ status: 'rejected', decidedAt: at, decidedBy: ids.orgId, rejection: { reason: 'unreadable', note: null } });

describe('payClockStart (what the customer’s reminders and Customer didn’t pay count from)', () => {
  it('the invoice was sent, nothing paid yet: from the send', () => {
    expect(payClockStart(invoice, [])).toEqual(SENT);
  });

  it('after a rejection: from the last rejection', () => {
    expect(payClockStart(invoice, [rejectedAt(h(2)), rejectedAt(h(1))])).toEqual(h(2));
  });

  it('after Sernus voided a payment (13.1): a fresh round from then', () => {
    expect(payClockStart(invoice, [payment({ method: 'cash', proofMediaId: null, status: 'voided', decidedAt: h(3), decidedBy: ids.orgId }), rejectedAt(h(1))])).toEqual(h(3));
  });

  it('stopped while a payment waits, while cash not received is with Sernus, and once paid or still a draft', () => {
    expect(payClockStart(invoice, [payment({})])).toBeNull();
    expect(payClockStart(invoice, [payment({ method: 'cash', proofMediaId: null, status: 'not_received', decidedAt: h(1), decidedBy: ids.orgId })])).toBeNull();
    expect(payClockStart({ ...invoice, status: 'paid' }, [])).toBeNull();
    expect(payClockStart({ ...invoice, status: 'draft', issuedAt: null }, [])).toBeNull();
  });
});

describe('customerReminderDue (a customer reminder job runs)', () => {
  it('due while the clock still runs from the same start: PaymentReminderDue with its number', () => {
    expect(customerReminderDue({ invoice, payments: [], from: SENT, n: 2, now: h(2) })).toEqual({ type: 'PaymentReminderDue', occurredAt: h(2), payload: { ...ids, amount: 250_000, n: 2 } });
  });

  it('nothing once a payment waits, or the clock restarted (a rejection), or it was paid', () => {
    expect(customerReminderDue({ invoice, payments: [payment({})], from: SENT, n: 1, now: h(1) })).toBeNull();
    expect(customerReminderDue({ invoice, payments: [rejectedAt(h(1.5))], from: SENT, n: 2, now: h(2) })).toBeNull();
    expect(customerReminderDue({ invoice: { ...invoice, status: 'paid' }, payments: [], from: SENT, n: 3, now: h(3) })).toBeNull();
  });
});

describe('providerReminderDue (a provider reminder job runs)', () => {
  it('a proof waits: the Owner and Admins are reminded', () => {
    expect(providerReminderDue({ payment: payment({}), n: 1, now: h(1.5) })).toEqual({
      type: 'PaymentConfirmReminderDue',
      occurredAt: h(1.5),
      payload: { paymentId: payment({}).id, ...ids, method: 'bank_transfer', recipients: 'managers', n: 1 },
    });
  });

  it('cash waits: the member who did the job is reminded (only they can confirm it)', () => {
    expect(providerReminderDue({ payment: payment({ method: 'cash', proofMediaId: null }), n: 2, now: h(2.5) })?.payload).toMatchObject({ method: 'cash', recipients: 'job_member', n: 2 });
  });

  it('nothing once it was decided', () => {
    expect(providerReminderDue({ payment: payment({ status: 'confirmed', decidedAt: h(1), decidedBy: ids.orgId }), n: 1, now: h(1.5) })).toBeNull();
    expect(providerReminderDue({ payment: rejectedAt(h(1)), n: 2, now: h(2.5) })).toBeNull();
  });
});
