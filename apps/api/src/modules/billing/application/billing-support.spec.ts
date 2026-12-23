import { beforeEach, describe, expect, it } from 'vitest';
import { FakeBillingJobs, InMemoryAdminFees, InMemoryInvoices, InMemoryPayments } from '../../../../test/fakes/billing.fakes.js';
import { FakeUnitOfWork } from '../../../../test/fakes/scheduling.fakes.js';
import { ConflictError, RuleViolationError } from '../../../shared/domain/errors.js';
import { Invoice } from '../domain/invoice.js';
import { Payment } from '../domain/payment.js';
import { BillingSupport } from './billing-support.js';

const ORG = '0190a000-0000-7000-8000-0000000000aa';
const B1 = '0190a000-0000-7000-8000-0000000000b1';
const CUSTOMER = '0190a000-0000-7000-8000-000000000c01';
const OP = '0190a000-0000-7000-8000-000000000e01';
const ADMIN = '0190a000-0000-7000-8000-000000000e02';
const SERNUS = '0190a000-0000-7000-8000-000000000a99';
const PAY = '0190a000-0000-7000-8000-000000000901';
const T0 = new Date('2026-12-22T05:00:00Z');
const minutes = (m: number) => new Date(T0.getTime() + m * 60_000);

let invoices: InMemoryInvoices;
let payments: InMemoryPayments;
let jobs: FakeBillingJobs;
let fees: InMemoryAdminFees;
let now: Date;
let support: BillingSupport;

const codeOf = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    if (e instanceof RuleViolationError) return e.code;
    throw e;
  }
  return 'no error';
};

const sentInvoice = () => {
  const i = Invoice.draft({ id: B1.replace('b', 'f'), bookingId: B1, orgId: ORG, customerId: CUSTOMER, lines: [{ description: 'AC cleaning', qty: 2, unitPrice: 100_000 }], adminFee: { amount: 5_000, waived: true }, allowsCash: true, service: null, by: ADMIN, now: T0 });
  i.send({ by: ADMIN, role: 'admin', seenVersion: 0, now: T0, warranties: [] });
  i.pullEvents();
  invoices.rows.set(B1, i);
  return i;
};

const cashNotReceived = async () => {
  const s = invoices.rows.get(B1)!.snapshot();
  const p = Payment.submit({ id: PAY, invoice: { id: s.id, bookingId: B1, orgId: ORG, customerId: CUSTOMER, status: 'issued', total: 200_000 }, offered: ['bank_transfer', 'cash'], open: null, by: CUSTOMER, method: 'cash', proofMediaId: null, now: minutes(10) });
  p.cashNotReceived({ by: OP, onTheJob: true, reason: 'none', note: null, now: minutes(20) });
  p.pullEvents();
  await payments.create(p);
};

beforeEach(() => {
  invoices = new InMemoryInvoices();
  payments = new InMemoryPayments();
  jobs = new FakeBillingJobs();
  fees = new InMemoryAdminFees();
  now = minutes(60);
  support = new BillingSupport(jobs, invoices, payments, fees, new FakeUnitOfWork(), { now: () => now });
  sentInvoice();
});

describe('BillingSupport (Sernus on a report, 13.1)', () => {
  it('payment facts: the invoice, the amount due and every payment; whether it can still be reopened', async () => {
    expect(await support.facts(B1)).toEqual({ invoiceStatus: 'issued', amountDue: 200_000, payments: [], canReopenInvoice: true, customerDidntPayOpensAt: minutes(300), paymentProblemOpensAt: null });
    await cashNotReceived();
    const facts = await support.facts(B1);
    expect(facts?.payments).toMatchObject([{ id: PAY, method: 'cash', status: 'not_received', amount: 200_000 }]);
    expect(facts?.canReopenInvoice).toBe(false);
    expect(await support.facts('0190a000-0000-7000-8000-0000000000b9')).toBeNull();
  });

  it('ask to pay: the open payment is voided and cash is no longer offered; a fresh round (PaymentVoided)', async () => {
    await cashNotReceived();
    await support.askToPay(B1, SERNUS, PAY);
    expect(payments.rows.get(PAY)!.snapshot()).toMatchObject({ status: 'voided', decidedBy: SERNUS, decidedAt: now });
    expect(payments.events).toMatchObject([{ type: 'PaymentVoided' }]);
    expect(invoices.rows.get(B1)!.snapshot().allowsCash).toBe(false);
  });

  it('ask to pay with no open payment only stops cash; never on a draft or a paid invoice', async () => {
    await support.askToPay(B1, SERNUS, null);
    expect(invoices.rows.get(B1)!.snapshot().allowsCash).toBe(false);
    invoices.rows.get(B1)!.markPaid();
    expect(await codeOf(support.askToPay(B1, SERNUS, null))).toBe('INVOICE_NOT_DUE');
  });

  it('mark received: the open payment is confirmed, the invoice paid, the admin fee written and the booking completed', async () => {
    await cashNotReceived();
    await support.markReceived(B1, SERNUS, PAY);
    expect(payments.rows.get(PAY)!.snapshot()).toMatchObject({ status: 'confirmed', decidedBy: SERNUS });
    expect(invoices.rows.get(B1)!.snapshot().status).toBe('paid');
    expect(fees.entries).toMatchObject([{ bookingId: B1, amount: 0, waived: true, completedAt: now }]);
    expect(jobs.completed).toEqual([B1]);
  });

  it('mark received needs an open payment', async () => {
    expect(await codeOf(support.markReceived(B1, SERNUS, null))).toBe('NO_OPEN_PAYMENT');
  });

  it('reopen: back to a draft, once, before any payment', async () => {
    await support.reopenInvoice(B1);
    expect(invoices.rows.get(B1)!.snapshot()).toMatchObject({ status: 'draft', reopenedAt: now });
    expect(invoices.events).toMatchObject([{ type: 'InvoiceReopened' }]);
    expect(await codeOf(support.reopenInvoice(B1))).toBe('INVOICE_NOT_REOPENABLE');
  });

  it('reopen is refused once a payment was submitted', async () => {
    await cashNotReceived();
    expect(await codeOf(support.reopenInvoice(B1))).toBe('INVOICE_NOT_REOPENABLE');
  });

  it('acts only on the payment Sernus looked at: another open payment, or one that appeared, is a conflict', async () => {
    const OTHER = '0190a000-0000-7000-8000-000000000902';
    await expect(support.askToPay(B1, SERNUS, OTHER)).rejects.toBeInstanceOf(ConflictError);
    await cashNotReceived();
    await expect(support.askToPay(B1, SERNUS, null)).rejects.toBeInstanceOf(ConflictError);
    await expect(support.markReceived(B1, SERNUS, OTHER)).rejects.toBeInstanceOf(ConflictError);
    expect(payments.rows.get(PAY)!.snapshot().status).toBe('not_received');
    expect(invoices.rows.get(B1)!.snapshot().allowsCash).toBe(true);
  });

  it('locks the invoice first, so a payment submitted at the same time waits (reopen, ask to pay, mark received)', async () => {
    await support.reopenInvoice(B1);
    sentInvoice();
    await support.askToPay(B1, SERNUS, null);
    await cashNotReceived();
    await support.markReceived(B1, SERNUS, PAY);
    expect(invoices.locked).toEqual([B1, B1, B1]);
  });
});
