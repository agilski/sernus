import { beforeEach, describe, expect, it } from 'vitest';
import { FakeBillingDeposits, FakeBillingEvents, FakePaymentTimers, InMemoryInvoices, InMemoryPayments, InMemoryRefunds } from '../../../../test/fakes/billing.fakes.js';
import { Invoice } from '../domain/invoice.js';
import { Payment } from '../domain/payment.js';
import { PaymentTimersUseCase, RunPaymentTimerUseCase } from './payment-timers.js';

const ORG = '0190a000-0000-7000-8000-0000000000aa';
const B1 = '0190a000-0000-7000-8000-0000000000b1';
const INV = '0190a000-0000-7000-8000-0000000000f1';
const PAY = '0190a000-0000-7000-8000-0000000000e1';
const CUSTOMER = '0190a000-0000-7000-8000-000000000c01';
const ADMIN = '0190a000-0000-7000-8000-000000000e02';
const SENT = new Date('2026-12-22T03:00:00Z');
const h = (n: number) => new Date(SENT.getTime() + n * 3_600_000);

let invoices: InMemoryInvoices;
let payments: InMemoryPayments;
let queue: FakePaymentTimers;
let events: FakeBillingEvents;
let now: Date;
let deposits: FakeBillingDeposits;
let timers: PaymentTimersUseCase;
let run: RunPaymentTimerUseCase;

const submit = async (method: 'bank_transfer' | 'cash' = 'bank_transfer', at = h(0.5)) => {
  const invoice = invoices.rows.get(B1)!.snapshot();
  const p = Payment.submit({
    id: PAY,
    invoice: { id: INV, bookingId: B1, orgId: ORG, customerId: CUSTOMER, status: invoice.status, total: 200_000 },
    offered: ['bank_transfer', 'qris', 'cash'],
    open: null,
    by: CUSTOMER,
    method,
    proofMediaId: method === 'cash' ? null : '0190a000-0000-7000-8000-0000000000e2',
    now: at,
  });
  await payments.create(p);
  return p;
};

beforeEach(() => {
  invoices = new InMemoryInvoices();
  payments = new InMemoryPayments();
  queue = new FakePaymentTimers();
  events = new FakeBillingEvents();
  now = h(1);
  deposits = new FakeBillingDeposits();
  timers = new PaymentTimersUseCase(queue, payments, deposits);
  run = new RunPaymentTimerUseCase(invoices, payments, new InMemoryRefunds(), events, { now: () => now });
  const i = Invoice.draft({ id: INV, bookingId: B1, orgId: ORG, customerId: CUSTOMER, lines: [{ description: 'AC cleaning', qty: 2, unitPrice: 100_000 }], adminFee: { amount: 5_000, waived: true }, allowsCash: true, service: null, by: ADMIN, now: SENT });
  i.send({ by: ADMIN, role: 'admin', seenVersion: 0, now: SENT, warranties: [] });
  i.pullEvents();
  invoices.rows.set(B1, i);
});

describe('PaymentTimersUseCase (scheduling)', () => {
  it('the invoice is sent: customer reminders at +1h, +2h, +3h of this round', async () => {
    await timers.roundStarted({ invoiceId: INV, bookingId: B1 }, SENT);
    expect(queue.list()).toEqual([1, 2, 3].map((n) => ({ job: { kind: 'customer-reminder', bookingId: B1, invoiceId: INV, from: SENT.toISOString(), n }, at: h(n) })));
  });

  it('a payment is submitted: provider reminders at +1h and +2h', async () => {
    await timers.paymentSubmitted({ paymentId: PAY, purpose: 'invoice', bookingId: B1 }, h(0.5));
    expect(queue.list()).toEqual([1, 2].map((n) => ({ job: { kind: 'provider-reminder', paymentId: PAY, n }, at: h(0.5 + n) })));
  });

  it('a deposit proof (12.3): provider reminders 2 hours after it and 6 hours before the first day', async () => {
    deposits.rows.set(B1, { bookingId: B1, orgId: ORG, customerId: CUSTOMER, status: 'deposit_due', amount: 900_000, dueBy: null, proofWaiting: true, paidAt: null, latest: h(30) });
    await timers.paymentSubmitted({ paymentId: PAY, purpose: 'deposit', bookingId: B1 }, h(0.5));
    expect(queue.list()).toEqual([
      { job: { kind: 'provider-reminder', paymentId: PAY, n: 1 }, at: h(2.5) },
      { job: { kind: 'provider-reminder', paymentId: PAY, n: 2 }, at: h(30) },
    ]);
  });

  it('confirming removes the payment’s reminders', async () => {
    await submit();
    await timers.paymentSubmitted({ paymentId: PAY, purpose: 'invoice', bookingId: B1 }, h(0.5));
    await timers.paymentConfirmed({ paymentId: PAY });
    expect(queue.list()).toEqual([]);
  });
});

describe('RunPaymentTimerUseCase (a job runs)', () => {
  const customerJob = (n: number, from = SENT) => ({ kind: 'customer-reminder' as const, bookingId: B1, invoiceId: INV, from: from.toISOString(), n });

  it('a customer reminder of the running round: PaymentReminderDue goes out', async () => {
    expect(await run.execute(customerJob(1))).toBe(true);
    expect(events.events).toEqual([{ type: 'PaymentReminderDue', occurredAt: now, payload: { invoiceId: INV, bookingId: B1, orgId: ORG, customerId: CUSTOMER, amount: 200_000, n: 1 } }]);
  });

  it('nothing once a payment waits, or the invoice is gone', async () => {
    await submit();
    expect(await run.execute(customerJob(1))).toBe(false);
    invoices.rows.clear();
    expect(await run.execute(customerJob(2))).toBe(false);
    expect(events.events).toEqual([]);
  });

  it('a provider reminder while the payment waits; nothing once decided or gone', async () => {
    const p = await submit('cash');
    now = h(1.5);
    expect(await run.execute({ kind: 'provider-reminder', paymentId: PAY, n: 1 })).toBe(true);
    expect(events.events[0]).toMatchObject({ type: 'PaymentConfirmReminderDue', payload: { paymentId: PAY, recipients: 'job_member', n: 1 } });
    p.cashNotReceived({ by: ADMIN, onTheJob: true, reason: 'none', note: null, now: h(2) });
    await payments.save(p);
    expect(await run.execute({ kind: 'provider-reminder', paymentId: PAY, n: 2 })).toBe(false);
    expect(await run.execute({ kind: 'provider-reminder', paymentId: '0190a000-0000-7000-8000-0000000000e9', n: 1 })).toBe(false);
  });
});
