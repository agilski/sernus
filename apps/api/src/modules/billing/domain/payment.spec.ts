import { describe, expect, it } from 'vitest';
import { ForbiddenError, RuleViolationError } from '../../../shared/domain/errors.js';
import { Payment, type PayableInvoice } from './payment.js';

const AT = new Date('2026-12-22T05:00:00Z');
const LATER = new Date('2026-12-22T05:30:00Z');
const PAY = '0190a000-0000-7000-8000-0000000000e1';
const PROOF = '0190a000-0000-7000-8000-0000000000e2';
const CUSTOMER = '0190a000-0000-7000-8000-0000000000d1';
const OWNER = '0190a000-0000-7000-8000-0000000000a1';
const OP = '0190a000-0000-7000-8000-0000000000a2';
const invoice: PayableInvoice = {
  id: '0190a000-0000-7000-8000-0000000000f1',
  bookingId: '0190a000-0000-7000-8000-0000000000b1',
  orgId: '0190a000-0000-7000-8000-0000000000c1',
  customerId: CUSTOMER,
  status: 'issued',
  total: 250_000,
};
const ALL = ['bank_transfer', 'qris', 'cash'] as const;
const ids = { paymentId: PAY, purpose: 'invoice' as const, invoiceId: invoice.id, bookingId: invoice.bookingId, orgId: invoice.orgId, customerId: CUSTOMER };

const submit = (input: Partial<Parameters<typeof Payment.submit>[0]> = {}) =>
  Payment.submit({ id: PAY, invoice, offered: ALL, open: null, by: CUSTOMER, method: 'bank_transfer', proofMediaId: PROOF, now: AT, ...input });
const pending = (method: 'bank_transfer' | 'qris' | 'cash' = 'bank_transfer') => {
  const p = submit({ method, proofMediaId: method === 'cash' ? null : PROOF });
  p.pullEvents();
  return p;
};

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

describe('Payment.submit (the customer pays the submitted invoice)', () => {
  it('a transfer with proof: pending, for the invoice total; PaymentSubmitted', () => {
    const p = submit();
    expect(p.snapshot()).toMatchObject({ id: PAY, method: 'bank_transfer', amount: 250_000, proofMediaId: PROOF, status: 'pending', submittedAt: AT, decidedAt: null, decidedBy: null });
    expect(p.pullEvents()).toEqual([{ type: 'PaymentSubmitted', occurredAt: AT, payload: { ...ids, method: 'bank_transfer', amount: 250_000 } }]);
  });

  it('QRIS also needs the proof; cash ("I paid in cash") takes none', () => {
    expect(submit({ method: 'qris' }).snapshot().status).toBe('pending');
    expect(code(() => submit({ method: 'qris', proofMediaId: null }))).toBe('PROOF_REQUIRED');
    expect(code(() => submit({ proofMediaId: null }))).toBe('PROOF_REQUIRED');
    expect(submit({ method: 'cash', proofMediaId: null }).snapshot()).toMatchObject({ method: 'cash', proofMediaId: null, status: 'pending' });
    expect(code(() => submit({ method: 'cash', proofMediaId: PROOF }))).toBe('PROOF_NOT_ALLOWED');
  });

  it('only a method the business offers (no main account, no QR code, cash on quotes)', () => {
    expect(code(() => submit({ offered: ['qris', 'cash'] }))).toBe('METHOD_NOT_OFFERED');
    expect(code(() => submit({ method: 'cash', proofMediaId: null, offered: ['bank_transfer', 'qris'] }))).toBe('METHOD_NOT_OFFERED');
  });

  it('only the booking’s customer', () => {
    expect(code(() => submit({ by: OWNER }))).toBe('FORBIDDEN');
  });

  it('only a submitted invoice not paid yet', () => {
    expect(code(() => submit({ invoice: { ...invoice, status: 'draft' } }))).toBe('INVOICE_NOT_DUE');
    expect(code(() => submit({ invoice: { ...invoice, status: 'paid' } }))).toBe('INVOICE_NOT_DUE');
  });

  it('one payment at a time: not while one waits, nor while cash not received is with Sernus', () => {
    expect(code(() => submit({ open: 'pending' }))).toBe('PAYMENT_OPEN');
    expect(code(() => submit({ open: 'not_received' }))).toBe('PAYMENT_UNDER_REVIEW');
  });
});

describe('confirm (Confirm received / Cash received → the booking completes)', () => {
  it('a proof by the Owner or an Admin; PaymentConfirmed', () => {
    for (const role of ['owner', 'admin'] as const) {
      const p = pending();
      p.confirm({ by: OWNER, role, onTheJob: false, now: LATER });
      expect(p.snapshot()).toMatchObject({ status: 'confirmed', decidedAt: LATER, decidedBy: OWNER });
      expect(p.pullEvents()).toEqual([{ type: 'PaymentConfirmed', occurredAt: LATER, payload: { ...ids, method: 'bank_transfer', amount: 250_000 } }]);
    }
  });

  it('not a proof by an operator, even the one on the job', () => {
    expect(code(() => pending('qris').confirm({ by: OP, role: 'operator', onTheJob: true, now: LATER }))).toBe('FORBIDDEN');
  });

  it('cash only by the member who did the job, never the Owner or an Admin who wasn’t', () => {
    const p = pending('cash');
    p.confirm({ by: OP, role: 'operator', onTheJob: true, now: LATER });
    expect(p.snapshot()).toMatchObject({ status: 'confirmed', decidedBy: OP });
    expect(code(() => pending('cash').confirm({ by: OWNER, role: 'owner', onTheJob: false, now: LATER }))).toBe('FORBIDDEN');
    const ownerDidIt = pending('cash');
    ownerDidIt.confirm({ by: OWNER, role: 'owner', onTheJob: true, now: LATER });
    expect(ownerDidIt.snapshot().status).toBe('confirmed');
  });

  it('once: a decided payment stays as it is', () => {
    const p = pending();
    p.confirm({ by: OWNER, role: 'owner', onTheJob: false, now: LATER });
    expect(code(() => p.confirm({ by: OWNER, role: 'owner', onTheJob: false, now: LATER }))).toBe('PAYMENT_DECIDED');
    expect(code(() => p.reject({ by: OWNER, role: 'owner', reason: 'other', note: null, now: LATER }))).toBe('PAYMENT_DECIDED');
  });
});

describe('reject (a transfer or QRIS proof)', () => {
  it('by the Owner or an Admin with a reason and an optional note; PaymentRejected', () => {
    const p = pending();
    p.reject({ by: OWNER, role: 'admin', reason: 'amount_mismatch', note: 'Only Rp 200.000 came in', now: LATER });
    expect(p.snapshot()).toMatchObject({ status: 'rejected', decidedAt: LATER, decidedBy: OWNER, rejection: { reason: 'amount_mismatch', note: 'Only Rp 200.000 came in' } });
    expect(p.pullEvents()).toEqual([{ type: 'PaymentRejected', occurredAt: LATER, payload: { ...ids, reason: 'amount_mismatch' } }]);
  });

  it('not by an operator; never cash (that is Not received)', () => {
    expect(code(() => pending().reject({ by: OP, role: 'operator', reason: 'unreadable', note: null, now: LATER }))).toBe('FORBIDDEN');
    expect(code(() => pending('cash').reject({ by: OWNER, role: 'owner', reason: 'not_received', note: null, now: LATER }))).toBe('NOT_FOR_CASH');
  });
});

describe('cashNotReceived (Not received: a report to Sernus)', () => {
  it('by the member who did the job, with a reason; the booking stays Finished; CashNotReceived', () => {
    const p = pending('cash');
    p.cashNotReceived({ by: OP, onTheJob: true, reason: 'less', note: 'Got Rp 200.000', now: LATER });
    expect(p.snapshot()).toMatchObject({ status: 'not_received', decidedAt: LATER, decidedBy: OP, cashNotReceived: { reason: 'less', note: 'Got Rp 200.000' } });
    expect(p.pullEvents()).toEqual([{ type: 'CashNotReceived', occurredAt: LATER, payload: { ...ids, reason: 'less', by: OP } }]);
  });

  it('only cash, only the member on the job, only while it waits', () => {
    expect(code(() => pending().cashNotReceived({ by: OP, onTheJob: true, reason: 'none', note: null, now: LATER }))).toBe('ONLY_FOR_CASH');
    expect(code(() => pending('cash').cashNotReceived({ by: OWNER, onTheJob: false, reason: 'none', note: null, now: LATER }))).toBe('FORBIDDEN');
    const p = pending('cash');
    p.cashNotReceived({ by: OP, onTheJob: true, reason: 'none', note: null, now: LATER });
    expect(code(() => p.confirm({ by: OP, role: 'operator', onTheJob: true, now: LATER }))).toBe('PAYMENT_DECIDED');
  });
});

describe('Payment.submitDeposit (a quote’s deposit, 12.3)', () => {
  const deposit = { bookingId: invoice.bookingId, orgId: invoice.orgId, customerId: CUSTOMER, amount: 2_700_000 };
  const pay = (input: Partial<Parameters<typeof Payment.submitDeposit>[0]> = {}) =>
    Payment.submitDeposit({ id: PAY, deposit, offered: ['bank_transfer', 'qris'], open: null, by: CUSTOMER, method: 'qris', proofMediaId: PROOF, now: AT, ...input });

  it('a transfer or QRIS proof for the deposit amount, no invoice; PaymentSubmitted says it is a deposit', () => {
    const p = pay();
    expect(p.snapshot()).toMatchObject({ purpose: 'deposit', invoiceId: null, amount: 2_700_000, method: 'qris', status: 'pending' });
    expect(p.pullEvents()).toMatchObject([{ type: 'PaymentSubmitted', payload: { paymentId: PAY, invoiceId: null, purpose: 'deposit', bookingId: invoice.bookingId, amount: 2_700_000, method: 'qris' } }]);
  });

  it('never cash; always a proof; only the customer; one at a time', () => {
    expect(code(() => pay({ method: 'cash', proofMediaId: null, offered: ['bank_transfer', 'qris', 'cash'] }))).toBe('METHOD_NOT_OFFERED');
    expect(code(() => pay({ proofMediaId: null }))).toBe('PROOF_REQUIRED');
    expect(code(() => pay({ by: OWNER }))).toBe('FORBIDDEN');
    expect(code(() => pay({ open: 'pending' }))).toBe('PAYMENT_OPEN');
  });

  it('the Owner or an Admin confirms or rejects it like any proof', () => {
    const p = pay();
    p.pullEvents();
    expect(code(() => p.confirm({ by: OP, role: 'operator', onTheJob: true, now: LATER }))).toBe('FORBIDDEN');
    p.confirm({ by: OWNER, role: 'owner', onTheJob: false, now: LATER });
    expect(p.pullEvents()).toMatchObject([{ type: 'PaymentConfirmed', payload: { purpose: 'deposit', invoiceId: null } }]);
  });
});

describe('Sernus on a payment case (13.1)', () => {
  it('voids a waiting or not-received payment: the customer pays again by transfer or QRIS; PaymentVoided', () => {
    const p = pending('cash');
    p.cashNotReceived({ by: OP, onTheJob: true, reason: 'none', note: null, now: AT });
    p.pullEvents();
    p.voidBySernus({ by: OWNER, now: LATER });
    expect(p.snapshot()).toMatchObject({ status: 'voided', decidedAt: LATER, decidedBy: OWNER });
    expect(p.pullEvents()).toEqual([{ type: 'PaymentVoided', occurredAt: LATER, payload: ids }]);
    expect(code(() => p.voidBySernus({ by: OWNER, now: LATER }))).toBe('PAYMENT_DECIDED');
  });

  it('marks a waiting or not-received payment received: PaymentConfirmed, as the provider would', () => {
    const p = pending();
    p.confirmBySernus({ by: OWNER, now: LATER });
    expect(p.snapshot()).toMatchObject({ status: 'confirmed', decidedBy: OWNER });
    expect(p.pullEvents()).toEqual([{ type: 'PaymentConfirmed', occurredAt: LATER, payload: { ...ids, method: 'bank_transfer', amount: 250_000 } }]);
    const rejected = pending();
    rejected.reject({ by: OWNER, role: 'owner', reason: 'unreadable', note: null, now: AT });
    expect(code(() => rejected.confirmBySernus({ by: OWNER, now: LATER }))).toBe('PAYMENT_DECIDED');
  });
});
