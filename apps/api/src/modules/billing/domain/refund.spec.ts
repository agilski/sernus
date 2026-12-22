import { describe, expect, it } from 'vitest';
import { ForbiddenError, RuleViolationError } from '../../../shared/domain/errors.js';
import { Refund } from './refund.js';

const AT = new Date('2026-12-22T03:00:00Z');
const ids = { id: '0190a000-0000-7000-8000-0000000000f9', bookingId: '0190a000-0000-7000-8000-0000000000b1', orgId: '0190a000-0000-7000-8000-0000000000c1', customerId: '0190a000-0000-7000-8000-0000000000d1' };
const ADMIN = '0190a000-0000-7000-8000-0000000000a1';
const PROOF = '0190a000-0000-7000-8000-0000000000e9';
const days = (n: number) => new Date(AT.getTime() + n * 86_400_000);

const open = (amount: number, askedBy: 'customer' | 'provider' = 'customer') =>
  Refund.open({ ...ids, deposit: 300_000, amount, askedBy, reason: 'Event moved', by: ADMIN, now: AT });

const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    if (e instanceof RuleViolationError) return e.code;
    if (e instanceof ForbiddenError) return 'FORBIDDEN';
    throw e;
  }
  return 'none';
};

describe('Refund.open (a quote cancelled after its deposit, 12.5)', () => {
  it('an amount to refund is due within 3 days; the Owner and Admins are told', () => {
    const refund = open(150_000);
    expect(refund.snapshot()).toMatchObject({ status: 'due', amount: 150_000, deposit: 300_000, askedBy: 'customer', dueBy: days(3), proofMediaId: null, refundedAt: null });
    expect(refund.pullEvents()).toEqual([
      { type: 'RefundDue', occurredAt: AT, payload: { refundId: ids.id, bookingId: ids.bookingId, orgId: ids.orgId, customerId: ids.customerId, amount: 150_000, dueBy: days(3).toISOString(), by: ADMIN } },
    ]);
  });

  it('no refund: nothing is due and nobody is chased', () => {
    const refund = open(0);
    expect(refund.snapshot()).toMatchObject({ status: 'none', amount: 0, dueBy: null });
    expect(refund.pullEvents()).toEqual([]);
  });

  it('never more than the deposit, never negative or a fraction', () => {
    expect(code(() => open(300_001))).toBe('REFUND_TOO_LARGE');
    expect(code(() => open(-1))).toBe('INVALID_REFUND');
    expect(code(() => open(1.5))).toBe('INVALID_REFUND');
    expect(code(() => open(300_000))).toBe('none');
  });
});

describe('recording the refund (transfer proof)', () => {
  it('the Owner or an Admin uploads the proof: refunded, done (no customer step); the customer is told', () => {
    const refund = open(150_000);
    refund.pullEvents();
    refund.record({ by: ADMIN, role: 'admin', proofMediaId: PROOF, now: days(1) });
    expect(refund.snapshot()).toMatchObject({ status: 'refunded', proofMediaId: PROOF, refundedAt: days(1), refundedBy: ADMIN, dueBy: days(3) });
    expect(refund.pullEvents()).toEqual([
      { type: 'RefundRecorded', occurredAt: days(1), payload: { refundId: ids.id, bookingId: ids.bookingId, orgId: ids.orgId, customerId: ids.customerId, amount: 150_000, by: ADMIN } },
    ]);
  });

  it('late is still allowed', () => {
    const refund = open(150_000);
    refund.record({ by: ADMIN, role: 'owner', proofMediaId: PROOF, now: days(10) });
    expect(refund.snapshot().status).toBe('refunded');
  });

  it('only once, only when something is due, only the Owner or an Admin', () => {
    const refund = open(150_000);
    expect(code(() => refund.record({ by: ADMIN, role: 'operator', proofMediaId: PROOF, now: days(1) }))).toBe('FORBIDDEN');
    refund.record({ by: ADMIN, role: 'admin', proofMediaId: PROOF, now: days(1) });
    expect(code(() => refund.record({ by: ADMIN, role: 'admin', proofMediaId: PROOF, now: days(2) }))).toBe('REFUND_DONE');
    expect(code(() => open(0).record({ by: ADMIN, role: 'admin', proofMediaId: PROOF, now: days(1) }))).toBe('REFUND_DONE');
  });
});

describe('refund reminders (1, 2 and 3 days after the cancel)', () => {
  it('while due: the n-th reminder, overdue from the deadline on', () => {
    const refund = open(150_000);
    refund.pullEvents();
    expect(refund.remind({ n: 1, now: days(1) })).toBe(true);
    expect(refund.remind({ n: 3, now: days(3) })).toBe(true);
    expect(refund.pullEvents()).toEqual([
      { type: 'RefundReminderDue', occurredAt: days(1), payload: { refundId: ids.id, bookingId: ids.bookingId, orgId: ids.orgId, amount: 150_000, dueBy: days(3).toISOString(), n: 1, overdue: false } },
      { type: 'RefundReminderDue', occurredAt: days(3), payload: { refundId: ids.id, bookingId: ids.bookingId, orgId: ids.orgId, amount: 150_000, dueBy: days(3).toISOString(), n: 3, overdue: true } },
    ]);
  });

  it('nothing once refunded, or with no refund', () => {
    const refund = open(150_000);
    refund.record({ by: ADMIN, role: 'admin', proofMediaId: PROOF, now: days(1) });
    refund.pullEvents();
    expect(refund.remind({ n: 2, now: days(2) })).toBe(false);
    expect(open(0).remind({ n: 1, now: days(1) })).toBe(false);
    expect(refund.pullEvents()).toEqual([]);
  });
});
