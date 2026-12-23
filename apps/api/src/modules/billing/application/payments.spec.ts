import { beforeEach, describe, expect, it } from 'vitest';
import type { ProviderMemberRole } from '@sernus/contracts';
import { FakeBillingDeposits, FakeBillingJobs, FakePaymentDetails, FakePaymentProofs, InMemoryAdminFees, InMemoryInvoices, InMemoryPayments } from '../../../../test/fakes/billing.fakes.js';
import { FakeUnitOfWork } from '../../../../test/fakes/scheduling.fakes.js';
import { ConflictError, ForbiddenError, NotFoundError, RuleViolationError } from '../../../shared/domain/errors.js';
import { Invoice } from '../domain/invoice.js';
import { DepositPaymentsUseCase } from './deposit-payments.js';
import { PaymentsUseCase } from './payments.js';

const ORG = '0190a000-0000-7000-8000-0000000000aa';
const OTHER_ORG = '0190a000-0000-7000-8000-0000000000bb';
const B1 = '0190a000-0000-7000-8000-0000000000b1';
const B2 = '0190a000-0000-7000-8000-0000000000b2';
const CUSTOMER = '0190a000-0000-7000-8000-000000000c01';
const OTHER_CUSTOMER = '0190a000-0000-7000-8000-000000000c02';
const OP = '0190a000-0000-7000-8000-000000000e01';
const ADMIN = '0190a000-0000-7000-8000-000000000e02';
const OTHER_OP = '0190a000-0000-7000-8000-000000000e03';
const P1 = '0190a000-0000-7000-8000-000000000901';
const P2 = '0190a000-0000-7000-8000-000000000902';
const T0 = new Date('2026-12-22T05:00:00Z');
const as = (userId: string, role: ProviderMemberRole = 'operator', orgId = ORG) => ({ userId, orgId, role });
const customer = (userId = CUSTOMER) => ({ userId, kind: 'customer' as const, sessionId: 's' });
const bank = { bank: 'bca' as const, accountNumber: '1234567890', accountHolder: 'AC Teknik Jaya' };
const qris = { url: 'https://media.test/qris.png', urlExpiresAt: null };

let invoices: InMemoryInvoices;
let payments: InMemoryPayments;
let jobs: FakeBillingJobs;
let details: FakePaymentDetails;
let proofs: FakePaymentProofs;
let fees: InMemoryAdminFees;
let now: Date;
let pay: PaymentsUseCase;

const codeOf = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    if (e instanceof RuleViolationError) return e.code;
    if (e instanceof ForbiddenError) return 'FORBIDDEN';
    if (e instanceof NotFoundError) return 'NOT_FOUND';
    if (e instanceof ConflictError) return 'CONFLICT';
    throw e;
  }
  return 'no error';
};

/** A final invoice for `bookingId`, submitted unless `draft`. */
const invoice = (bookingId = B1, { draft = false, allowsCash = true, deposit = 0 } = {}) => {
  const i = Invoice.draft({
    id: bookingId.replace('b', 'f'),
    bookingId,
    orgId: ORG,
    customerId: CUSTOMER,
    lines: [{ description: 'AC cleaning', qty: 2, unitPrice: 100_000 }],
    adminFee: { amount: 5_000, waived: true },
    allowsCash,
    service: null,
    deposit,
    by: ADMIN,
    now: T0,
  });
  if (!draft) i.send({ by: ADMIN, role: 'admin', seenVersion: 0, now: T0, warranties: [] });
  i.pullEvents();
  invoices.rows.set(bookingId, i);
};

const transfer = (mediaId = P1) => pay.submit(customer(), B1, { method: 'bank_transfer', proofMediaId: mediaId });
const cash = () => pay.submit(customer(), B1, { method: 'cash' });
const minutes = (m: number) => new Date(T0.getTime() + m * 60_000);

beforeEach(() => {
  invoices = new InMemoryInvoices();
  payments = new InMemoryPayments();
  jobs = new FakeBillingJobs();
  jobs.onJob.set(B1, OP);
  details = new FakePaymentDetails();
  details.details.set(ORG, { bank, qris });
  proofs = new FakePaymentProofs();
  proofs.uploads.set(P1, CUSTOMER);
  proofs.uploads.set(P2, CUSTOMER);
  now = minutes(30);
  fees = new InMemoryAdminFees();
  const uow = new FakeUnitOfWork();
  const clock = { now: () => now };
  pay = new PaymentsUseCase(jobs, invoices, payments, details, proofs, fees, uow, clock, new DepositPaymentsUseCase(new FakeBillingDeposits(), payments, details, proofs, uow, clock));
  invoice();
});

describe('the payment screen (C03 Payment)', () => {
  it('submitting locks the invoice first, so Sernus reopening it at the same time waits', async () => {
    await cash();
    expect(invoices.locked).toEqual([B1]);
  });

  it('the customer sees the total, the methods offered, where to pay, and can pay', async () => {
    expect(await pay.forCustomer(customer(), B1)).toEqual({ bookingId: B1, purpose: 'invoice', amount: 200_000, methods: ['bank_transfer', 'qris', 'cash'], bank, qris, canPay: true, customerDidntPayOpensAt: minutes(300).toISOString(), paymentProblemOpensAt: null, dueBy: null, payments: [] });
  });

  it('only methods the business has: no main account, no QR code; no cash on a quote', async () => {
    details.details.set(ORG, { bank: null, qris });
    expect((await pay.forCustomer(customer(), B1)).methods).toEqual(['qris', 'cash']);
    invoice(B2, { allowsCash: false });
    details.details.set(ORG, { bank, qris: null });
    expect((await pay.forCustomer(customer(), B2)).methods).toEqual(['bank_transfer']);
  });

  it('nobody else’s booking, and nothing while the invoice is a draft', async () => {
    expect(await codeOf(pay.forCustomer(customer(OTHER_CUSTOMER), B1))).toBe('NOT_FOUND');
    invoice(B2, { draft: true });
    expect(await codeOf(pay.forCustomer(customer(), B2))).toBe('NOT_FOUND');
  });

  it('the team: the Owner, Admins and the member on the job; nobody else', async () => {
    expect((await pay.forTeam(as(ADMIN, 'admin'), B1)).amount).toBe(200_000);
    expect((await pay.forTeam(as(OP), B1)).amount).toBe(200_000);
    expect(await codeOf(pay.forTeam(as(OTHER_OP), B1))).toBe('NOT_FOUND');
    expect(await codeOf(pay.forTeam(as(ADMIN, 'admin', OTHER_ORG), B1))).toBe('NOT_FOUND');
  });
});

describe('a quote’s balance (roadmap 12.5)', () => {
  it('the customer pays the total minus the deposit paid, by transfer or QRIS', async () => {
    invoice(B1, { allowsCash: false, deposit: 60_000 });
    expect(await pay.forCustomer(customer(), B1)).toMatchObject({ purpose: 'invoice', amount: 140_000, methods: ['bank_transfer', 'qris'] });
    const screen = await transfer();
    expect(screen.payments[0]).toMatchObject({ amount: 140_000, status: 'pending' });
    expect(payments.events.at(-1)).toMatchObject({ type: 'PaymentSubmitted', payload: { amount: 140_000 } });
  });
});

describe('submit (Submit proof / I paid in cash)', () => {
  it('a transfer with the customer’s proof: pending, the proof attached, no new payment until it is checked', async () => {
    const screen = await transfer();
    expect(screen.canPay).toBe(false);
    expect(screen.payments).toEqual([
      {
        id: expect.any(String),
        method: 'bank_transfer',
        amount: 200_000,
        status: 'pending',
        proof: { id: P1, status: 'ready', url: `https://media.test/${P1}`, thumbnailUrl: null, urlExpiresAt: null },
        submittedAt: now.toISOString(),
        decidedAt: null,
        rejection: null,
        cashNotReceived: null,
      },
    ]);
    expect(proofs.attached.get(P1)).toBe(screen.payments[0]!.id);
    expect(payments.events.map((e) => e.type)).toEqual(['PaymentSubmitted']);
    expect(await codeOf(transfer(P2))).toBe('PAYMENT_OPEN');
  });

  it('a proof that isn’t the customer’s own unused upload is refused, and nothing is saved', async () => {
    proofs.uploads.set(P1, OTHER_CUSTOMER);
    expect(await codeOf(transfer())).toBe('INVALID_PROOF');
    expect(payments.rows.size).toBe(0);
  });

  it('only the booking’s customer, only a submitted invoice', async () => {
    expect(await codeOf(pay.submit(customer(OTHER_CUSTOMER), B1, { method: 'cash' }))).toBe('NOT_FOUND');
    invoice(B2, { draft: true });
    expect(await codeOf(pay.submit(customer(), B2, { method: 'cash' }))).toBe('NOT_FOUND');
  });

  it('a method the business doesn’t offer is refused', async () => {
    details.details.set(ORG, { bank: null, qris });
    expect(await codeOf(transfer())).toBe('METHOD_NOT_OFFERED');
  });
});

describe('confirm (Confirm received → Completed)', () => {
  it('the Owner or an Admin confirms a proof: the payment is confirmed, the invoice paid and the booking completed together', async () => {
    const id = (await transfer()).payments[0]!.id;
    now = minutes(45);
    const done = await pay.confirm(as(ADMIN, 'admin'), B1, { paymentId: id });
    expect(done).toMatchObject({ id: B1, status: 'completed' });
    expect(done.payment.payments[0]).toMatchObject({ id, status: 'confirmed', decidedAt: now.toISOString() });
    expect(done.payment.canPay).toBe(false);
    expect(invoices.rows.get(B1)!.snapshot().status).toBe('paid');
    expect(payments.events.map((e) => e.type)).toEqual(['PaymentSubmitted', 'PaymentConfirmed']);
    expect(jobs.completed).toEqual([B1]);
    expect(fees.entries).toEqual([{ bookingId: B1, invoiceId: invoices.rows.get(B1)!.snapshot().id, orgId: ORG, amount: 0, waived: true, completedAt: now }]);
  });

  it('an operator can’t confirm a proof; nothing changes', async () => {
    const id = (await transfer()).payments[0]!.id;
    expect(await codeOf(pay.confirm(as(OP), B1, { paymentId: id }))).toBe('FORBIDDEN');
    expect(payments.rows.get(id)!.snapshot().status).toBe('pending');
    expect(invoices.rows.get(B1)!.snapshot().status).toBe('issued');
    expect(fees.entries).toEqual([]);
  });

  it('a payment of another booking, or another business, is not found; a decided one stays', async () => {
    const id = (await transfer()).payments[0]!.id;
    expect(await codeOf(pay.confirm(as(ADMIN, 'admin'), B2, { paymentId: id }))).toBe('NOT_FOUND');
    expect(await codeOf(pay.confirm(as(ADMIN, 'admin', OTHER_ORG), B1, { paymentId: id }))).toBe('NOT_FOUND');
    await pay.confirm(as(ADMIN, 'admin'), B1, { paymentId: id });
    expect(await codeOf(pay.confirm(as(ADMIN, 'admin'), B1, { paymentId: id }))).toBe('PAYMENT_DECIDED');
  });
});

describe('reject (a transfer or QRIS proof)', () => {
  it('with a reason: the customer sees why and pays again', async () => {
    const id = (await transfer()).payments[0]!.id;
    const screen = await pay.reject(as(ADMIN, 'admin'), B1, { paymentId: id, reason: 'amount_mismatch', note: 'Only Rp 150.000 came in' });
    expect(screen.payments[0]).toMatchObject({ status: 'rejected', rejection: { reason: 'amount_mismatch', note: 'Only Rp 150.000 came in' } });
    const seen = await pay.forCustomer(customer(), B1);
    expect(seen.canPay).toBe(true);
    const again = await transfer(P2);
    expect(again.payments.map((p) => p.status)).toEqual(['pending', 'rejected']);
    expect(invoices.rows.get(B1)!.snapshot().status).toBe('issued');
  });

  it('not by an operator', async () => {
    const id = (await transfer()).payments[0]!.id;
    expect(await codeOf(pay.reject(as(OP), B1, { paymentId: id, reason: 'unreadable', note: null }))).toBe('FORBIDDEN');
  });
});

describe('cash (standard bookings)', () => {
  it('the customer’s "I paid in cash", then the member who did the job confirms: Completed', async () => {
    const id = (await cash()).payments[0]!.id;
    expect(await codeOf(pay.confirm(as(ADMIN, 'admin'), B1, { paymentId: id }))).toBe('FORBIDDEN');
    expect(await codeOf(pay.confirm(as(OTHER_OP), B1, { paymentId: id }))).toBe('NOT_FOUND');
    const done = await pay.confirm(as(OP), B1, { paymentId: id });
    expect(done.status).toBe('completed');
    expect(invoices.rows.get(B1)!.snapshot().status).toBe('paid');
  });

  it('not on a quote', async () => {
    invoice(B2, { allowsCash: false });
    expect(await codeOf(pay.submit(customer(), B2, { method: 'cash' }))).toBe('METHOD_NOT_OFFERED');
  });

  it('Not received: a report to Sernus; the booking stays Finished and no new payment until Sernus acts', async () => {
    const id = (await cash()).payments[0]!.id;
    expect(await codeOf(pay.cashNotReceived(as(ADMIN, 'admin'), B1, { paymentId: id, reason: 'none', note: null }))).toBe('FORBIDDEN');
    expect(await codeOf(pay.cashNotReceived(as(OTHER_OP), B1, { paymentId: id, reason: 'none', note: null }))).toBe('NOT_FOUND');
    const screen = await pay.cashNotReceived(as(OP), B1, { paymentId: id, reason: 'less', note: 'Got Rp 150.000' });
    expect(screen.payments[0]).toMatchObject({ status: 'not_received', cashNotReceived: { reason: 'less', note: 'Got Rp 150.000' } });
    expect(screen.canPay).toBe(false);
    expect(payments.events.map((e) => e.type)).toEqual(['PaymentSubmitted', 'CashNotReceived']);
    expect(jobs.completed).toEqual([]);
    expect(await codeOf(transfer())).toBe('PAYMENT_UNDER_REVIEW');
  });
});


describe('report unlock times on the screen (9.3)', () => {
  const at = (m: number) => minutes(m).toISOString();

  it('Customer didn’t pay opens 5 hours after the send; none while a payment waits; Report a payment problem 3 hours after it was submitted', async () => {
    expect(await pay.forTeam(as(ADMIN, 'admin'), B1)).toMatchObject({ customerDidntPayOpensAt: at(300), paymentProblemOpensAt: null });
    const screen = await transfer();
    expect(screen).toMatchObject({ customerDidntPayOpensAt: null, paymentProblemOpensAt: at(30 + 180) });
  });

  it('a rejection starts a fresh round: 5 hours from the rejection', async () => {
    const id = (await transfer()).payments[0]!.id;
    now = minutes(100);
    const screen = await pay.reject(as(ADMIN, 'admin'), B1, { paymentId: id, reason: 'unreadable', note: null });
    expect(screen).toMatchObject({ customerDidntPayOpensAt: at(400), paymentProblemOpensAt: null });
  });

  it('neither once paid', async () => {
    const id = (await transfer()).payments[0]!.id;
    const done = await pay.confirm(as(ADMIN, 'admin'), B1, { paymentId: id });
    expect(done.payment).toMatchObject({ customerDidntPayOpensAt: null, paymentProblemOpensAt: null });
  });
});
