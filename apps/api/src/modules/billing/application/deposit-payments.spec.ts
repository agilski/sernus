import { beforeEach, describe, expect, it } from 'vitest';
import type { ProviderMemberRole } from '@sernus/contracts';
import { FakeBillingDeposits, FakeBillingJobs, FakePaymentDetails, FakePaymentProofs, InMemoryAdminFees, InMemoryInvoices, InMemoryPayments } from '../../../../test/fakes/billing.fakes.js';
import { FakeUnitOfWork } from '../../../../test/fakes/scheduling.fakes.js';
import { ConflictError, ForbiddenError, NotFoundError, RuleViolationError } from '../../../shared/domain/errors.js';
import { Invoice } from '../domain/invoice.js';
import { Payment } from '../domain/payment.js';
import { DepositPaymentsUseCase } from './deposit-payments.js';
import { PaymentsUseCase } from './payments.js';

const ORG = '0190a000-0000-7000-8000-0000000000aa';
const OTHER_ORG = '0190a000-0000-7000-8000-0000000000bb';
const B1 = '0190a000-0000-7000-8000-0000000000b1';
const CUSTOMER = '0190a000-0000-7000-8000-000000000c01';
const OTHER_CUSTOMER = '0190a000-0000-7000-8000-000000000c02';
const OP = '0190a000-0000-7000-8000-000000000e01';
const ADMIN = '0190a000-0000-7000-8000-000000000e02';
const P1 = '0190a000-0000-7000-8000-000000000901';
const P2 = '0190a000-0000-7000-8000-000000000902';
const T0 = new Date('2027-01-05T02:00:00Z');
const hours = (h: number) => new Date(T0.getTime() + h * 3_600_000);
const as = (userId: string, role: ProviderMemberRole = 'operator', orgId = ORG) => ({ userId, orgId, role });
const customer = (userId = CUSTOMER) => ({ userId, kind: 'customer' as const, sessionId: 's' });
const bank = { bank: 'bca' as const, accountNumber: '1234567890', accountHolder: 'AC Teknik Jaya' };
const qris = { url: 'https://media.test/qris.png', urlExpiresAt: null };

let payments: InMemoryPayments;
let invoices: InMemoryInvoices;
let deposits: FakeBillingDeposits;
let details: FakePaymentDetails;
let proofs: FakePaymentProofs;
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

const transfer = (mediaId = P1) => pay.submit(customer(), B1, { method: 'bank_transfer', proofMediaId: mediaId });
const waiting = async () => (await transfer()).payments[0]!.id;

beforeEach(() => {
  payments = new InMemoryPayments();
  invoices = new InMemoryInvoices();
  deposits = new FakeBillingDeposits();
  now = hours(1);
  deposits.now = () => now;
  deposits.rows.set(B1, { bookingId: B1, orgId: ORG, customerId: CUSTOMER, status: 'deposit_due', amount: 2_700_000, dueBy: hours(24), proofWaiting: false, paidAt: null, latest: hours(48) });
  details = new FakePaymentDetails();
  details.details.set(ORG, { bank, qris });
  proofs = new FakePaymentProofs();
  proofs.uploads.set(P1, CUSTOMER);
  proofs.uploads.set(P2, CUSTOMER);
  const uow = new FakeUnitOfWork();
  const clock = { now: () => now };
  const deposit = new DepositPaymentsUseCase(deposits, payments, details, proofs, uow, clock);
  pay = new PaymentsUseCase(new FakeBillingJobs(), invoices, payments, details, proofs, new InMemoryAdminFees(), uow, clock, deposit);
});

describe('paying a quote’s deposit (12.3)', () => {
  it('the customer sees the deposit, its deadline and the methods (never cash) on the payment screen', async () => {
    expect(await pay.forCustomer(customer(), B1)).toEqual({
      bookingId: B1,
      purpose: 'deposit',
      amount: 2_700_000,
      methods: ['bank_transfer', 'qris'],
      bank,
      qris,
      canPay: true,
      customerDidntPayOpensAt: null,
      paymentProblemOpensAt: null,
      dueBy: hours(24).toISOString(),
      payments: [],
    });
  });

  it('another customer, and a booking with no deposit or invoice, find nothing', async () => {
    expect(await codeOf(pay.forCustomer(customer(OTHER_CUSTOMER), B1))).toBe('NOT_FOUND');
    deposits.rows.clear();
    expect(await codeOf(pay.forCustomer(customer(), B1))).toBe('NOT_FOUND');
  });

  it('a proof pauses the deadline and waits for the provider; cash is refused', async () => {
    expect(await codeOf(pay.submit(customer(), B1, { method: 'cash' }))).toBe('METHOD_NOT_OFFERED');
    const screen = await transfer();
    expect(screen).toMatchObject({ canPay: false, dueBy: null, payments: [{ method: 'bank_transfer', amount: 2_700_000, status: 'pending' }] });
    expect(payments.events.map((e) => e.type)).toEqual(['PaymentSubmitted']);
    expect(payments.events[0]!.payload).toMatchObject({ purpose: 'deposit', invoiceId: null, bookingId: B1 });
    expect(await codeOf(transfer(P2))).toBe('DEPOSIT_PROOF_WAITING');
  });

  it('a proof after the deadline is refused and nothing is written', async () => {
    now = hours(24);
    expect(await codeOf(transfer())).toBe('DEPOSIT_OVERDUE');
    expect(payments.rows.size).toBe(0);
  });

  it('a proof that is not the customer’s own upload is refused', async () => {
    proofs.uploads.set(P1, OTHER_CUSTOMER);
    expect(await codeOf(transfer())).toBe('INVALID_PROOF');
  });

  it('the Owner or an Admin confirms it: the booking is Booked and the deposit paid', async () => {
    const id = await waiting();
    const paid = await pay.confirm(as(ADMIN, 'admin'), B1, { paymentId: id });
    expect(paid).toMatchObject({ id: B1, status: 'booked', payment: { purpose: 'deposit', canPay: false, payments: [{ id, status: 'confirmed' }] } });
    expect(deposits.rows.get(B1)).toMatchObject({ status: 'booked', paidAt: now });
    expect(payments.events.map((e) => e.type)).toEqual(['PaymentSubmitted', 'PaymentConfirmed']);
  });

  it('an operator, or another business, can’t see or decide a deposit', async () => {
    const id = await waiting();
    expect(await codeOf(pay.forTeam(as(OP), B1))).toBe('NOT_FOUND');
    expect(await codeOf(pay.confirm(as(OP), B1, { paymentId: id }))).toBe('NOT_FOUND');
    expect(await codeOf(pay.confirm(as(ADMIN, 'admin', OTHER_ORG), B1, { paymentId: id }))).toBe('NOT_FOUND');
    expect((await pay.forTeam(as(ADMIN, 'owner'), B1)).payments).toHaveLength(1);
  });

  it('a rejection lets the customer pay again before the new deadline', async () => {
    const id = await waiting();
    const screen = await pay.reject(as(ADMIN, 'admin'), B1, { paymentId: id, reason: 'amount_mismatch', note: null });
    expect(screen).toMatchObject({ canPay: true, dueBy: hours(7).toISOString(), payments: [{ id, status: 'rejected' }] });
    await pay.submit(customer(), B1, { method: 'qris', proofMediaId: P2 });
    expect((await pay.forCustomer(customer(), B1)).payments.map((p) => p.status)).toEqual(['pending', 'rejected']);
  });

  it('a rejection with no time left cancels the booking; the screen can’t be paid', async () => {
    deposits.rejectOutcome = 'cancelled';
    const id = await waiting();
    expect(await pay.reject(as(ADMIN, 'admin'), B1, { paymentId: id, reason: 'not_received', note: null })).toMatchObject({ canPay: false, dueBy: null });
  });

  it('only the deposit’s own payments are decided on its screen', async () => {
    await waiting();
    const invoicePayment = Payment.submit({
      id: '0190a000-0000-7000-8000-000000000a99',
      invoice: { id: '0190a000-0000-7000-8000-0000000000f1', bookingId: B1, orgId: ORG, customerId: CUSTOMER, status: 'issued', total: 100_000 },
      offered: ['bank_transfer'],
      open: null,
      by: CUSTOMER,
      method: 'bank_transfer',
      proofMediaId: '0190a000-0000-7000-8000-000000000a98',
      now,
    });
    await payments.create(invoicePayment);
    expect(await codeOf(pay.confirm(as(ADMIN, 'admin'), B1, { paymentId: invoicePayment.snapshot().id }))).toBe('NOT_FOUND');
  });

  it('the deposit stays what there is to pay while the final invoice is a draft; once sent, the invoice is', async () => {
    const draft = Invoice.draft({ id: '0190a000-0000-7000-8000-0000000000f1', bookingId: B1, orgId: ORG, customerId: CUSTOMER, lines: [{ description: 'Rest', qty: 1, unitPrice: 6_300_000 }], adminFee: { amount: 5_000, waived: true }, allowsCash: false, service: null, by: ADMIN, now });
    invoices.rows.set(B1, draft);
    expect((await pay.forCustomer(customer(), B1)).purpose).toBe('deposit');
    draft.send({ by: ADMIN, role: 'admin', seenVersion: 0, now, warranties: [] });
    expect(await pay.forCustomer(customer(), B1)).toMatchObject({ purpose: 'invoice', amount: 6_300_000, dueBy: null });
  });

  it('a deposit has no cash to report', async () => {
    const id = await waiting();
    expect(await codeOf(pay.cashNotReceived(as(OP), B1, { paymentId: id, reason: 'none', note: null }))).toBe('NOT_FOUND');
  });
});
