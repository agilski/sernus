import { beforeEach, describe, expect, it } from 'vitest';
import type { ProviderMemberRole } from '@sernus/contracts';
import { FakeBillingDeposits, FakePaymentTimers, FakeRefundProofs, FakeBillingEvents, InMemoryRefunds } from '../../../../test/fakes/billing.fakes.js';
import { FakeUnitOfWork } from '../../../../test/fakes/scheduling.fakes.js';
import { ForbiddenError, NotFoundError, RuleViolationError } from '../../../shared/domain/errors.js';
import { RefundsUseCase, RefundTimersUseCase } from './refunds.js';
import { RunPaymentTimerUseCase } from './payment-timers.js';
import { InMemoryInvoices, InMemoryPayments } from '../../../../test/fakes/billing.fakes.js';

const ORG = '0190a000-0000-7000-8000-0000000000aa';
const OTHER_ORG = '0190a000-0000-7000-8000-0000000000bb';
const B1 = '0190a000-0000-7000-8000-0000000000b1';
const CUSTOMER = '0190a000-0000-7000-8000-000000000c01';
const OTHER_CUSTOMER = '0190a000-0000-7000-8000-000000000c02';
const ADMIN = '0190a000-0000-7000-8000-000000000e02';
const OP = '0190a000-0000-7000-8000-000000000e01';
const PROOF = '0190a000-0000-7000-8000-0000000000e9';
const T0 = new Date('2026-12-22T03:00:00Z');
const days = (n: number) => new Date(T0.getTime() + n * 86_400_000);
const as = (userId: string, role: ProviderMemberRole = 'admin', orgId = ORG) => ({ userId, orgId, role });
const customer = (userId = CUSTOMER) => ({ userId, kind: 'customer' as const, sessionId: 's' });

let deposits: FakeBillingDeposits;
let refunds: InMemoryRefunds;
let proofs: FakeRefundProofs;
let timers: FakePaymentTimers;
let now: Date;
let use: RefundsUseCase;

const codeOf = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    if (e instanceof RuleViolationError) return e.code;
    if (e instanceof ForbiddenError) return 'FORBIDDEN';
    if (e instanceof NotFoundError) return 'NOT_FOUND';
    throw e;
  }
  return 'no error';
};

beforeEach(() => {
  now = T0;
  deposits = new FakeBillingDeposits();
  deposits.now = () => now;
  deposits.rows.set(B1, { bookingId: B1, orgId: ORG, customerId: CUSTOMER, status: 'booked', amount: 300_000, dueBy: null, proofWaiting: false, paidAt: days(-2), latest: days(5) });
  refunds = new InMemoryRefunds();
  proofs = new FakeRefundProofs();
  proofs.uploads.set(PROOF, ADMIN);
  timers = new FakePaymentTimers();
  use = new RefundsUseCase(deposits, refunds, proofs, new FakeUnitOfWork(), { now: () => now });
});

const cancelPartial = () => use.cancel(as(ADMIN), B1, { version: 4, askedBy: 'customer', refund: { kind: 'partial', amount: 100_000 }, reason: 'Moved the date' });

describe('cancel after the deposit (QT-18, QT-19)', () => {
  it('the booking is cancelled and the refund opened in the same unit of work: due in 3 days', async () => {
    const done = await cancelPartial();
    expect(done).toEqual({
      id: B1,
      status: 'cancelled',
      version: 5,
      operatorMemberId: null,
      refund: { bookingId: B1, status: 'due', amount: 100_000, deposit: 300_000, askedBy: 'customer', reason: 'Moved the date', cancelledAt: T0.toISOString(), dueBy: days(3).toISOString(), proof: null, refundedAt: null },
    });
    expect(refunds.events.map((e) => e.type)).toEqual(['RefundDue']);
  });

  it('no refund: recorded, nothing due', async () => {
    const done = await use.cancel(as(ADMIN, 'owner'), B1, { version: 4, askedBy: 'customer', refund: { kind: 'none' }, reason: 'Terms: no refund' });
    expect(done.refund).toMatchObject({ status: 'none', amount: 0, dueBy: null });
    expect(refunds.events).toEqual([]);
  });

  it('the provider asked: the whole deposit', async () => {
    expect((await use.cancel(as(ADMIN), B1, { version: 4, askedBy: 'provider', reason: 'Team sick' })).refund).toMatchObject({ amount: 300_000, askedBy: 'provider' });
  });

  it('refused by booking (an operator, not paid): no refund opened', async () => {
    expect(await codeOf(use.cancel(as(OP, 'operator'), B1, { version: 4, askedBy: 'provider', reason: 'x' }))).toBe('FORBIDDEN');
    deposits.rows.set(B1, { ...deposits.rows.get(B1)!, paidAt: null, status: 'deposit_due' });
    expect(await codeOf(use.cancel(as(ADMIN), B1, { version: 4, askedBy: 'provider', reason: 'x' }))).toBe('DEPOSIT_NOT_PAID');
    expect(refunds.rows.size).toBe(0);
  });
});

describe('the refund screen and its proof', () => {
  it('the customer and the Owner or Admins read it; operators, other customers and businesses don’t', async () => {
    await cancelPartial();
    expect((await use.forCustomer(customer(), B1)).status).toBe('due');
    expect((await use.forTeam(as(ADMIN, 'owner'), B1)).status).toBe('due');
    expect(await codeOf(use.forTeam(as(OP, 'operator'), B1))).toBe('NOT_FOUND');
    expect(await codeOf(use.forTeam(as(ADMIN, 'admin', OTHER_ORG), B1))).toBe('NOT_FOUND');
    expect(await codeOf(use.forCustomer(customer(OTHER_CUSTOMER), B1))).toBe('NOT_FOUND');
  });

  it('no refund for this booking is not found', async () => {
    expect(await codeOf(use.forCustomer(customer(), B1))).toBe('NOT_FOUND');
  });

  it('the Owner or an Admin uploads the transfer proof: refunded, the customer sees it', async () => {
    await cancelPartial();
    now = days(1);
    const view = await use.record(as(ADMIN), B1, { proofMediaId: PROOF });
    expect(view).toMatchObject({ status: 'refunded', refundedAt: days(1).toISOString(), proof: { id: PROOF, url: `https://media.test/${PROOF}` } });
    expect(await use.forCustomer(customer(), B1)).toEqual(view);
    expect(refunds.events.map((e) => e.type)).toEqual(['RefundDue', 'RefundRecorded']);
  });

  it('a file that isn’t theirs, twice, an operator, or nothing due: refused', async () => {
    await cancelPartial();
    proofs.uploads.set('0190a000-0000-7000-8000-0000000000e8', OP);
    expect(await codeOf(use.record(as(ADMIN), B1, { proofMediaId: '0190a000-0000-7000-8000-0000000000e8' }))).toBe('INVALID_PROOF');
    expect(await codeOf(use.record(as(OP, 'operator'), B1, { proofMediaId: PROOF }))).toBe('NOT_FOUND');
    await use.record(as(ADMIN), B1, { proofMediaId: PROOF });
    expect(await codeOf(use.record(as(ADMIN), B1, { proofMediaId: PROOF }))).toBe('REFUND_DONE');
  });
});

describe('refund reminders (1, 2 and 3 days after the cancel)', () => {
  it('RefundDue schedules them; each raises a reminder only while due; RefundRecorded removes them', async () => {
    const refundTimers = new RefundTimersUseCase(timers);
    await cancelPartial();
    const refundId = [...refunds.rows.keys()][0]!;
    await refundTimers.refundDue({ refundId }, T0);
    expect(timers.list()).toEqual([1, 2, 3].map((n) => ({ job: { kind: 'refund-reminder', refundId, n }, at: days(n) })));

    const events = new FakeBillingEvents();
    const run = new RunPaymentTimerUseCase(new InMemoryInvoices(), new InMemoryPayments(), refunds, events, { now: () => now });
    now = days(1);
    expect(await run.execute({ kind: 'refund-reminder', refundId, n: 1 })).toBe(true);
    expect(events.events).toMatchObject([{ type: 'RefundReminderDue', payload: { refundId, n: 1, overdue: false } }]);

    await use.record(as(ADMIN), B1, { proofMediaId: PROOF });
    expect(await run.execute({ kind: 'refund-reminder', refundId, n: 2 })).toBe(false);
    await refundTimers.refundRecorded({ refundId });
    expect(timers.list()).toEqual([]);
  });
});
