import { describe, expect, it } from 'vitest';
import { ConflictError, ForbiddenError, RuleViolationError } from '../../../shared/domain/errors.js';
import { Invoice } from './invoice.js';

const AT = new Date('2026-12-22T03:00:00Z');
const SENT = new Date('2026-12-22T03:20:00Z');
const LATER = new Date('2026-12-22T04:00:00Z');
const ids = { id: '0190a000-0000-7000-8000-0000000000f1', bookingId: '0190a000-0000-7000-8000-0000000000b1', orgId: '0190a000-0000-7000-8000-0000000000c1', customerId: '0190a000-0000-7000-8000-0000000000d1' };
const OP = '0190a000-0000-7000-8000-0000000000a2';
const ADMIN = '0190a000-0000-7000-8000-0000000000a1';
const service = { description: 'AC cleaning', qty: 2, unitPrice: 100_000 };
const extra = { description: 'Freon refill', qty: 1, unitPrice: 150_000 };
const event = (total: number, occurredAt: Date, balance = total) => ({
  type: 'InvoiceIssued',
  occurredAt,
  payload: { invoiceId: ids.id, bookingId: ids.bookingId, orgId: ids.orgId, customerId: ids.customerId, total, balance },
});

const job = { services: [{ listingId: '0190a000-0000-7000-8000-0000000000e1', title: 'AC cleaning' }], finishedOn: '2026-12-22' };
const draft = (lines = [service], waived = true) => Invoice.draft({ ...ids, lines, adminFee: { amount: 5_000, waived }, allowsCash: true, booked: job, by: OP, now: AT });
const sent = () => {
  const invoice = draft();
  invoice.send({ by: ADMIN, role: 'admin', seenVersion: 0, now: SENT, warranties: [] });
  invoice.pullEvents();
  return invoice;
};

const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    if (e instanceof RuleViolationError) return e.code;
    if (e instanceof ForbiddenError) return 'FORBIDDEN';
    if (e instanceof ConflictError) return 'CONFLICT';
    throw e;
  }
  return 'none';
};

describe('Invoice.draft (the job finished)', () => {
  it('a draft: revision 0, version 0, never sent, no event; totals from the lines and the fee snapshot', () => {
    const invoice = draft([service, extra], false);
    expect(invoice.snapshot()).toMatchObject({ ...ids, status: 'draft', version: 0, revision: 0, lines: [service, extra], adminFee: { amount: 5_000, waived: false }, issuedAt: null, updatedAt: AT, updatedBy: OP });
    expect(invoice.totals()).toEqual({ subtotal: 350_000, adminFeeCharged: 5_000, total: 355_000 });
    expect(invoice.pullEvents()).toEqual([]);
  });

  it('while the fee is waived the total is the subtotal', () => {
    expect(draft([service], true).totals()).toEqual({ subtotal: 200_000, adminFeeCharged: 0, total: 200_000 });
  });

  it('refuses no lines, more than 20, a zero subtotal and a subtotal over Rp 1 billion', () => {
    expect(code(() => draft([]))).toBe('INVALID_LINES');
    expect(code(() => draft(Array.from({ length: 21 }, () => extra)))).toBe('INVALID_LINES');
    expect(code(() => draft(Array.from({ length: 20 }, () => extra)))).toBe('none');
    expect(code(() => draft([{ description: 'Free check-up', qty: 1, unitPrice: 0 }]))).toBe('INVOICE_EMPTY');
    expect(code(() => draft([{ description: 'x', qty: 1, unitPrice: 1 }]))).toBe('none');
    expect(code(() => draft([{ description: 'Big', qty: 10, unitPrice: 100_000_000 }]))).toBe('none');
    expect(code(() => draft([{ description: 'Big', qty: 10, unitPrice: 100_000_000 }, { description: 'One more', qty: 1, unitPrice: 1 }]))).toBe('INVOICE_TOO_LARGE');
  });
});

describe('Invoice.send (Send invoice)', () => {
  it('the Owner or an Admin sends the draft: revision 1, issued now, InvoiceIssued', () => {
    for (const role of ['owner', 'admin'] as const) {
      const invoice = draft();
      invoice.send({ by: ADMIN, role, seenVersion: 0, now: SENT, warranties: [] });
      expect(invoice.snapshot()).toMatchObject({ status: 'issued', version: 1, revision: 1, issuedAt: SENT, updatedAt: SENT, updatedBy: ADMIN });
      expect(invoice.pullEvents()).toEqual([event(200_000, SENT)]);
    }
  });

  it('not an operator; not with an older version; only once', () => {
    expect(code(() => draft().send({ by: OP, role: 'operator', seenVersion: 0, now: SENT, warranties: [] }))).toBe('FORBIDDEN');
    expect(code(() => draft().send({ by: ADMIN, role: 'admin', seenVersion: 1, now: SENT, warranties: [] }))).toBe('CONFLICT');
    expect(code(() => sent().send({ by: ADMIN, role: 'admin', seenVersion: 1, now: LATER, warranties: [] }))).toBe('INVOICE_SENT');
  });
});

describe('Invoice warranties (11.2)', () => {
  const freon = { title: '1-year freon warranty', covered: 'Freon leaks', length: { value: 1, unit: 'years' as const } };
  const guarantee = { title: '30-day service guarantee', covered: 'The same fault again', length: { value: 30, unit: 'days' as const } };

  it('a draft keeps the booked services and the day the job finished, and shows no warranty', () => {
    expect(draft().snapshot()).toMatchObject({ booked: job, warranties: [] });
  });

  it('sending keeps a copy of the warranties covering the services, each ending the length after the job finished', () => {
    const invoice = draft();
    invoice.send({ by: ADMIN, role: 'admin', seenVersion: 0, now: SENT, warranties: [{ ...freon, serviceTitle: 'AC cleaning' }, { ...guarantee, serviceTitle: 'AC freon refill' }] });
    expect(invoice.snapshot().warranties).toEqual([
      { ...freon, serviceTitle: 'AC cleaning', endsOn: '2027-12-22' },
      { ...guarantee, serviceTitle: 'AC freon refill', endsOn: '2027-01-21' },
    ]);
  });

  it('an invoice drafted before warranties existed (no services kept) sends none', () => {
    const old = Invoice.restore({ ...draft().snapshot(), booked: null });
    old.send({ by: ADMIN, role: 'admin', seenVersion: 0, now: SENT, warranties: [{ ...freon, serviceTitle: 'AC cleaning' }] });
    expect(old.snapshot().warranties).toEqual([]);
  });

  it('a refused send keeps no copy', () => {
    const invoice = draft();
    expect(code(() => invoice.send({ by: OP, role: 'operator', seenVersion: 0, now: SENT, warranties: [{ ...freon, serviceTitle: 'AC cleaning' }] }))).toBe('FORBIDDEN');
    expect(invoice.snapshot().warranties).toEqual([]);
  });
});

describe('Invoice.edit', () => {
  it('a draft changes in place: no revision, no event, the version moves on', () => {
    const invoice = draft();
    expect(invoice.edit({ lines: [service, extra], by: ADMIN, role: 'admin', seenVersion: 0, now: LATER })).toBe(true);
    expect(invoice.snapshot()).toMatchObject({ status: 'draft', version: 1, revision: 0, lines: [service, extra], issuedAt: null, updatedAt: LATER, updatedBy: ADMIN });
    expect(invoice.pullEvents()).toEqual([]);
  });

  it('a submitted invoice is locked for good: no edit, even with the same lines', () => {
    for (const role of ['owner', 'admin'] as const) {
      const invoice = sent();
      expect(code(() => invoice.edit({ lines: [service, extra], by: ADMIN, role, seenVersion: 1, now: LATER }))).toBe('INVOICE_LOCKED');
      expect(code(() => invoice.edit({ lines: [service], by: ADMIN, role, seenVersion: 1, now: LATER }))).toBe('INVOICE_LOCKED');
      expect(invoice.snapshot()).toMatchObject({ status: 'issued', version: 1, revision: 1, lines: [service] });
      expect(invoice.pullEvents()).toEqual([]);
    }
  });

  it('an operator can’t edit, even the draft', () => {
    expect(code(() => draft().edit({ lines: [extra], by: OP, role: 'operator', seenVersion: 0, now: LATER }))).toBe('FORBIDDEN');
  });

  it('an older version on screen is a conflict', () => {
    const invoice = draft();
    invoice.edit({ lines: [extra], by: ADMIN, role: 'admin', seenVersion: 0, now: LATER });
    expect(code(() => invoice.edit({ lines: [service], by: ADMIN, role: 'admin', seenVersion: 0, now: LATER }))).toBe('CONFLICT');
  });

  it('the same lines again change nothing', () => {
    const invoice = draft();
    expect(invoice.edit({ lines: [{ ...service }], by: ADMIN, role: 'admin', seenVersion: 0, now: LATER })).toBe(false);
    expect(invoice.snapshot()).toMatchObject({ version: 0, revision: 0 });
    expect(invoice.pullEvents()).toEqual([]);
  });

  it('a paid invoice is locked', () => {
    const paid = Invoice.restore({ ...sent().snapshot(), status: 'paid' });
    expect(code(() => paid.edit({ lines: [extra], by: ADMIN, role: 'owner', seenVersion: 1, now: LATER }))).toBe('INVOICE_LOCKED');
    expect(code(() => paid.send({ by: ADMIN, role: 'owner', seenVersion: 1, now: LATER, warranties: [] }))).toBe('INVOICE_SENT');
  });

  it('the new lines follow the same limits', () => {
    expect(code(() => draft().edit({ lines: [{ description: 'Nothing', qty: 1, unitPrice: 0 }], by: ADMIN, role: 'admin', seenVersion: 0, now: LATER }))).toBe('INVOICE_EMPTY');
    expect(code(() => draft().edit({ lines: [], by: ADMIN, role: 'admin', seenVersion: 0, now: LATER }))).toBe('INVALID_LINES');
  });
});

describe('Invoice.markPaid (a payment was confirmed, 9.2)', () => {
  it('a submitted invoice becomes paid, one version on; nothing changes it after', () => {
    const invoice = sent();
    invoice.markPaid();
    expect(invoice.snapshot()).toMatchObject({ status: 'paid', version: 2 });
    expect(code(() => invoice.markPaid())).toBe('INVOICE_NOT_DUE');
    expect(code(() => invoice.edit({ lines: [extra], by: ADMIN, role: 'admin', seenVersion: 2, now: LATER }))).toBe('INVOICE_LOCKED');
  });

  it('a draft can’t be paid', () => {
    expect(code(() => draft().markPaid())).toBe('INVOICE_NOT_DUE');
  });
});


describe('Invoice.adminFeeEntry (written when the booking completes, 9.3)', () => {
  it('Rp 0 while the fee is waived, the snapshot amount after launch', () => {
    expect(draft([service], true).adminFeeEntry()).toEqual({ amount: 0, waived: true });
    expect(draft([service], false).adminFeeEntry()).toEqual({ amount: 5_000, waived: false });
  });
});

describe('a quote job’s balance (roadmap 12.5)', () => {
  const quoteDraft = (lines = [service], deposit = 60_000) =>
    Invoice.draft({ ...ids, lines, adminFee: { amount: 5_000, waived: true }, allowsCash: false, booked: null, deposit, by: OP, now: AT });
  const send = (invoice: Invoice) => invoice.send({ by: ADMIN, role: 'admin', seenVersion: invoice.snapshot().version, now: SENT, warranties: [] });

  it('the balance is the total minus the deposit paid; the event carries both', () => {
    const invoice = quoteDraft();
    expect(invoice.balance()).toBe(140_000);
    send(invoice);
    expect(invoice.pullEvents()).toEqual([event(200_000, SENT, 140_000)]);
  });

  it('without a deposit the balance is the total (standard jobs too)', () => {
    expect(draft().balance()).toBe(200_000);
    expect(quoteDraft([service], 0).balance()).toBe(200_000);
  });

  it('an invoice below the deposit can’t be sent; one equal to it leaves nothing to pay', () => {
    const low = quoteDraft([{ description: 'Setup', qty: 1, unitPrice: 59_999 }]);
    expect(code(() => send(low))).toBe('INVOICE_BELOW_DEPOSIT');
    expect(low.snapshot().status).toBe('draft');
    const equal = quoteDraft([{ description: 'Setup', qty: 1, unitPrice: 60_000 }]);
    send(equal);
    expect(equal.snapshot().status).toBe('issued');
    expect(equal.balance()).toBe(0);
  });

  it('the deposit counts against the total with the admin fee charged', () => {
    const invoice = Invoice.draft({ ...ids, lines: [{ description: 'Setup', qty: 1, unitPrice: 55_000 }], adminFee: { amount: 5_000, waived: false }, allowsCash: false, booked: null, deposit: 60_000, by: OP, now: AT });
    expect(invoice.balance()).toBe(0);
    expect(code(() => send(invoice))).toBe('none');
  });
});

describe('Invoice.reopen (Sernus, a wrong final invoice, 13.1)', () => {
  it('back to a draft once, before any payment; the next send is revision 2; InvoiceReopened', () => {
    const invoice = sent();
    invoice.reopen({ anyPayment: false, now: LATER });
    expect(invoice.snapshot()).toMatchObject({ status: 'draft', revision: 0, issuedAt: null, reopenedAt: LATER, version: 2 });
    expect(invoice.pullEvents()).toEqual([{ type: 'InvoiceReopened', occurredAt: LATER, payload: { invoiceId: ids.id, bookingId: ids.bookingId, orgId: ids.orgId, customerId: ids.customerId } }]);
    invoice.send({ by: ADMIN, role: 'admin', seenVersion: 2, now: LATER, warranties: [] });
    expect(invoice.snapshot()).toMatchObject({ status: 'issued', revision: 2 });
    expect(code(() => invoice.reopen({ anyPayment: false, now: LATER }))).toBe('INVOICE_NOT_REOPENABLE');
  });

  it('not once a payment was submitted, nor a draft or a paid invoice', () => {
    expect(code(() => sent().reopen({ anyPayment: true, now: LATER }))).toBe('INVOICE_NOT_REOPENABLE');
    expect(code(() => draft().reopen({ anyPayment: false, now: LATER }))).toBe('INVOICE_NOT_REOPENABLE');
    const paid = sent();
    paid.markPaid();
    expect(code(() => paid.reopen({ anyPayment: false, now: LATER }))).toBe('INVOICE_NOT_REOPENABLE');
  });
});
