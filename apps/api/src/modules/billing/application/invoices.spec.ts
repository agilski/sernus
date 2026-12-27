import { beforeEach, describe, expect, it } from 'vitest';
import type { ProviderMemberRole } from '@sernus/contracts';
import { FakeBillingJobs, FakeBillingWarranties, InMemoryAdminFees, InMemoryInvoices } from '../../../../test/fakes/billing.fakes.js';
import { FakeUnitOfWork } from '../../../../test/fakes/scheduling.fakes.js';
import { ConflictError, ForbiddenError, NotFoundError, RuleViolationError } from '../../../shared/domain/errors.js';
import { Invoice } from '../domain/invoice.js';
import type { FinishingJob } from './ports/billing.ports.js';
import { FinishAndInvoiceUseCase, InvoicesUseCase } from './invoices.js';

const ORG = '0190a000-0000-7000-8000-0000000000aa';
const OTHER_ORG = '0190a000-0000-7000-8000-0000000000bb';
const B1 = '0190a000-0000-7000-8000-0000000000b1';
const CUSTOMER = '0190a000-0000-7000-8000-000000000c01';
const OP = '0190a000-0000-7000-8000-000000000e01';
const ADMIN = '0190a000-0000-7000-8000-000000000e02';
const OTHER_OP = '0190a000-0000-7000-8000-000000000e03';
const T0 = new Date('2026-12-22T03:00:00Z');
const T1 = new Date('2026-12-22T03:30:00Z');
const as = (userId: string, role: ProviderMemberRole = 'operator', orgId = ORG) => ({ userId, orgId, role });
const customer = (userId = CUSTOMER) => ({ userId, kind: 'customer' as const, sessionId: 's' });
const service = { description: 'AC cleaning', qty: 2, unitPrice: 100_000 };
const extra = { description: 'Freon refill', qty: 1, unitPrice: 150_000 };

let invoices: InMemoryInvoices;
let jobs: FakeBillingJobs;
let standardJob: Omit<FinishingJob, 'by' | 'role' | 'now'>;
let warranties: FakeBillingWarranties;
let fees: InMemoryAdminFees;
const LISTING = '0190a000-0000-7000-8000-0000000000d1';
const FREON_LISTING = '0190a000-0000-7000-8000-0000000000d2';
const zones = { timeZoneOf: async (orgId: string) => (orgId === ORG ? 'Asia/Jayapura' : 'Asia/Jakarta') };
const freon = { title: '1-year freon warranty', covered: 'Freon leaks', length: { value: 1, unit: 'years' as const } };
let now: Date;
let finish: FinishAndInvoiceUseCase;
let read: InvoicesUseCase;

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

beforeEach(() => {
  invoices = new InMemoryInvoices();
  jobs = new FakeBillingJobs();
  jobs.job = standardJob = { bookingId: B1, orgId: ORG, customerId: CUSTOMER, type: 'standard', services: [{ listingId: LISTING, title: 'AC cleaning', quantity: 2, unitPrice: 100_000 }], adminFee: { amount: 5_000, waived: true }, quoteLines: null, depositPaid: 0 };
  jobs.now = T0;
  jobs.onJob.set(B1, OP);
  now = T1;
  warranties = new FakeBillingWarranties();
  const uow = new FakeUnitOfWork();
  finish = new FinishAndInvoiceUseCase(jobs, invoices, zones, uow);
  fees = new InMemoryAdminFees();
  read = new InvoicesUseCase(jobs, invoices, warranties, fees, uow, { now: () => now });
});

const T2 = new Date('2026-12-22T04:00:00Z');

describe('FinishAndInvoiceUseCase (Finish drafts the final invoice)', () => {
  it('left without lines, the draft is the booked service (quantity × unit price) with the fee row; nothing is sent', async () => {
    const done = await finish.execute(as(OP), B1, { version: 3 });
    expect(done).toMatchObject({ id: B1, status: 'finished', version: 4 });
    expect(done.invoice).toEqual({
      bookingId: B1,
      status: 'draft',
      version: 0,
      lines: [{ ...service, amount: 200_000 }],
      subtotal: 200_000,
      adminFee: 5_000,
      adminFeeWaived: true,
      adminFeeCharged: 0,
      total: 200_000,
      deposit: 0,
      balance: 200_000,
      issuedAt: null,
      updatedAt: T0.toISOString(),
      warranties: [],
    });
    expect(invoices.events).toEqual([]);
  });

  it('the draft keeps the booked service and the day it finished on the provider’s calendar (warranties run from it)', async () => {
    jobs.now = new Date('2026-12-22T16:30:00Z'); // 01:30 on 23 Dec in Jayapura
    await finish.execute(as(OP), B1, { version: 3 });
    expect(invoices.rows.get(B1)!.snapshot().booked).toEqual({ services: [{ listingId: LISTING, title: 'AC cleaning' }], finishedOn: '2026-12-23' });
  });

  it('several booked services draft one line each, in the order they were booked (15.3)', async () => {
    jobs.job = { ...standardJob, services: [{ listingId: LISTING, title: 'AC cleaning', quantity: 2, unitPrice: 100_000 }, { listingId: FREON_LISTING, title: 'AC freon refill', quantity: 1, unitPrice: 250_000 }] };
    const { invoice } = await finish.execute(as(OP), B1, { version: 3 });
    expect(invoice.lines).toEqual([
      { description: 'AC cleaning', qty: 2, unitPrice: 100_000, amount: 200_000 },
      { description: 'AC freon refill', qty: 1, unitPrice: 250_000, amount: 250_000 },
    ]);
    expect(invoice.total).toBe(450_000);
  });

  it('a custom quote job keeps no booked services (no warranties)', async () => {
    jobs.job = { ...standardJob, type: 'quote', services: [], quoteLines: [{ description: 'Stage', qty: 1, unitPrice: 400_000 }] };
    await finish.execute(as(OP), B1, { version: 3 });
    expect(invoices.rows.get(B1)!.snapshot().booked).toBeNull();
  });

  it('the Owner or an Admin may write the lines while finishing (extras agreed on site)', async () => {
    for (const role of ['owner', 'admin'] as const) {
      invoices = new InMemoryInvoices();
      finish = new FinishAndInvoiceUseCase(jobs, invoices, zones, new FakeUnitOfWork());
      const done = await finish.execute(as(ADMIN, role), B1, { version: 3, lines: [service, extra] });
      expect(done.invoice).toMatchObject({ status: 'draft', subtotal: 350_000, total: 350_000 });
    }
  });

  it('an operator can’t write lines: refused before the job is touched', async () => {
    expect(await codeOf(finish.execute(as(OP), B1, { version: 3, lines: [service, extra] }))).toBe('FORBIDDEN');
    expect(jobs.finished).toEqual([]);
  });

  it('lines the invoice refuses stop the Finish (nothing drafted)', async () => {
    expect(await codeOf(finish.execute(as(ADMIN, 'admin'), B1, { version: 3, lines: [{ description: 'Nothing', qty: 1, unitPrice: 0 }] }))).toBe('INVOICE_EMPTY');
    expect(invoices.rows.size).toBe(0);
    expect(jobs.finished).toEqual([]);
  });

  it('a refused Finish drafts nothing', async () => {
    jobs.job = new RuleViolationError('EVIDENCE_REQUIRED', 'x');
    expect(await codeOf(finish.execute(as(OP), B1, { version: 3 }))).toBe('EVIDENCE_REQUIRED');
    expect(invoices.rows.size).toBe(0);
  });
});

describe('InvoicesUseCase', () => {
  beforeEach(async () => {
    await finish.execute(as(OP), B1, { version: 3 });
  });

  it('the draft: the team sees it, the customer doesn’t; the Owner or an Admin edits it in place', async () => {
    expect(await codeOf(read.forCustomer(customer(), B1))).toBe('NOT_FOUND');
    expect((await read.forTeam(as(OP), B1)).status).toBe('draft');
    const view = await read.edit(as(ADMIN, 'admin'), B1, { version: 0, lines: [service, extra] });
    expect(view).toMatchObject({ status: 'draft', version: 1, subtotal: 350_000, issuedAt: null });
    expect(invoices.events).toEqual([]);
  });

  it('Submit: the customer sees it; an operator can’t; only once', async () => {
    expect(await codeOf(read.send(as(OP), B1, { version: 0 }))).toBe('FORBIDDEN');
    const view = await read.send(as(ADMIN, 'owner'), B1, { version: 0 });
    expect(view).toMatchObject({ status: 'issued', version: 1, total: 200_000, issuedAt: T1.toISOString(), updatedAt: T1.toISOString() });
    expect(await read.forCustomer(customer(), B1)).toEqual(view);
    expect(invoices.events.map((e) => e.payload)).toEqual([{ invoiceId: expect.any(String), bookingId: B1, orgId: ORG, customerId: CUSTOMER, total: 200_000, balance: 200_000 }]);
    expect(await codeOf(read.send(as(ADMIN, 'owner'), B1, { version: 1 }))).toBe('INVOICE_SENT');
  });

  it('once submitted it never changes: no edit by anyone, not even the same lines', async () => {
    await read.send(as(ADMIN, 'admin'), B1, { version: 0 });
    now = T2;
    for (const role of ['owner', 'admin'] as const) {
      expect(await codeOf(read.edit(as(ADMIN, role), B1, { version: 1, lines: [service, extra] }))).toBe('INVOICE_LOCKED');
      expect(await codeOf(read.edit(as(ADMIN, role), B1, { version: 1, lines: [service] }))).toBe('INVOICE_LOCKED');
    }
    expect(await read.forCustomer(customer(), B1)).toMatchObject({ version: 1, total: 200_000, updatedAt: T1.toISOString() });
    expect(invoices.events).toHaveLength(1);
  });

  it('sending keeps a copy of the warranties covering the booked service, with end dates; later changes don’t touch it', async () => {
    warranties.terms.set(`${ORG}|${LISTING}`, [freon]);
    expect((await read.forTeam(as(ADMIN, 'admin'), B1)).warranties).toEqual([]);
    const view = await read.send(as(ADMIN, 'admin'), B1, { version: 0 });
    const kept = [{ ...freon, serviceTitle: 'AC cleaning', endsOn: '2027-12-22' }];
    expect(view.warranties).toEqual(kept);
    warranties.terms.set(`${ORG}|${LISTING}`, []);
    expect((await read.forCustomer(customer(), B1)).warranties).toEqual(kept);
  });

  it('with several booked services, each one’s warranties are kept under its name', async () => {
    const guarantee = { title: '30-day service guarantee', covered: 'The same fault again', length: { value: 30, unit: 'days' as const } };
    invoices.rows.clear();
    jobs.job = { ...standardJob, services: [{ listingId: LISTING, title: 'AC cleaning', quantity: 1, unitPrice: 100_000 }, { listingId: FREON_LISTING, title: 'AC freon refill', quantity: 1, unitPrice: 250_000 }] };
    await finish.execute(as(OP), B1, { version: 3 });
    warranties.terms.set(`${ORG}|${LISTING}`, [guarantee]);
    warranties.terms.set(`${ORG}|${FREON_LISTING}`, [freon, guarantee]);
    const view = await read.send(as(ADMIN, 'admin'), B1, { version: 0 });
    expect(view.warranties.map((w) => [w.title, w.serviceTitle])).toEqual([
      ['30-day service guarantee', 'AC cleaning'],
      ['1-year freon warranty', 'AC freon refill'],
      ['30-day service guarantee', 'AC freon refill'],
    ]);
  });

  it('the same lines again: no change', async () => {
    expect((await read.edit(as(ADMIN, 'owner'), B1, { version: 0, lines: [service] })).version).toBe(0);
  });

  it('an operator can’t edit; another business sees nothing; an older version is a conflict', async () => {
    expect(await codeOf(read.edit(as(OP), B1, { version: 0, lines: [extra] }))).toBe('FORBIDDEN');
    expect(await codeOf(read.edit(as(ADMIN, 'admin', OTHER_ORG), B1, { version: 0, lines: [extra] }))).toBe('NOT_FOUND');
    expect(await codeOf(read.send(as(ADMIN, 'admin', OTHER_ORG), B1, { version: 0 }))).toBe('NOT_FOUND');
    await read.edit(as(ADMIN, 'admin'), B1, { version: 0, lines: [extra] });
    expect(await codeOf(read.edit(as(ADMIN, 'admin'), B1, { version: 0, lines: [service] }))).toBe('CONFLICT');
    expect(await codeOf(read.send(as(ADMIN, 'admin'), B1, { version: 0 }))).toBe('CONFLICT');
  });

  it('a change lost to a concurrent one is a conflict', async () => {
    invoices.save = async () => false;
    expect(await codeOf(read.edit(as(ADMIN, 'admin'), B1, { version: 0, lines: [extra] }))).toBe('CONFLICT');
    expect(await codeOf(read.send(as(ADMIN, 'admin'), B1, { version: 0 }))).toBe('CONFLICT');
  });

  it('a paid invoice is locked', async () => {
    await read.send(as(ADMIN, 'admin'), B1, { version: 0 });
    const paid = invoices.rows.get(B1)!.snapshot();
    invoices.rows.set(B1, Invoice.restore({ ...paid, status: 'paid' }));
    expect(await codeOf(read.edit(as(ADMIN, 'admin'), B1, { version: 1, lines: [extra] }))).toBe('INVOICE_LOCKED');
    expect(await codeOf(read.send(as(ADMIN, 'admin'), B1, { version: 1 }))).toBe('INVOICE_SENT');
  });

  it('the team: the Owner, Admins and the member on the job read it; other operators and businesses don’t', async () => {
    expect((await read.forTeam(as(OP), B1)).version).toBe(0);
    expect((await read.forTeam(as(ADMIN, 'admin'), B1)).version).toBe(0);
    expect((await read.forTeam(as(ADMIN, 'owner'), B1)).version).toBe(0);
    expect(await codeOf(read.forTeam(as(OTHER_OP), B1))).toBe('NOT_FOUND');
    expect(await codeOf(read.forTeam(as(ADMIN, 'admin', OTHER_ORG), B1))).toBe('NOT_FOUND');
  });

  it('only the booking’s customer reads a sent invoice; no invoice yet is not found', async () => {
    await read.send(as(ADMIN, 'admin'), B1, { version: 0 });
    expect(await codeOf(read.forCustomer(customer(OTHER_OP), B1))).toBe('NOT_FOUND');
    expect(await codeOf(read.forCustomer(customer(), '0190a000-0000-7000-8000-0000000000b2'))).toBe('NOT_FOUND');
  });
});

describe('a quote job’s final invoice and balance (roadmap 12.5)', () => {
  const quoteLines = [{ description: 'Stage setup', qty: 1, unitPrice: 400_000 }, { description: 'Sound', qty: 2, unitPrice: 50_000 }];
  const quoteJob = (depositPaid: number) => {
    jobs.job = { bookingId: B1, orgId: ORG, customerId: CUSTOMER, type: 'quote', services: [], adminFee: { amount: 5_000, waived: true }, quoteLines, depositPaid };
  };

  it('the draft starts from the quote’s lines, keeps the deposit and shows the balance', async () => {
    quoteJob(150_000);
    const { invoice } = await finish.execute(as(OP), B1, { version: 3 });
    expect(invoice).toMatchObject({ lines: quoteLines.map((l) => ({ ...l, amount: l.qty * l.unitPrice })), total: 500_000, deposit: 150_000, balance: 350_000 });
  });

  it('lines written while finishing replace the quote’s', async () => {
    quoteJob(150_000);
    const { invoice } = await finish.execute(as(ADMIN, 'admin'), B1, { version: 3, lines: [extra] });
    expect(invoice).toMatchObject({ lines: [{ ...extra, amount: 150_000 }], balance: 0 });
  });

  it('an invoice below the deposit can’t be sent', async () => {
    quoteJob(150_000);
    await finish.execute(as(OP), B1, { version: 3 });
    await read.edit(as(ADMIN, 'admin'), B1, { version: 0, lines: [{ description: 'Setup', qty: 1, unitPrice: 149_999 }] });
    expect(await codeOf(read.send(as(ADMIN, 'admin'), B1, { version: 1 }))).toBe('INVOICE_BELOW_DEPOSIT');
    expect(jobs.completed).toEqual([]);
  });

  it('an invoice equal to the deposit leaves nothing to pay: sending it completes the booking (paid, admin fee entry)', async () => {
    quoteJob(150_000);
    await finish.execute(as(OP), B1, { version: 3 });
    await read.edit(as(ADMIN, 'admin'), B1, { version: 0, lines: [{ description: 'Setup', qty: 1, unitPrice: 150_000 }] });
    const view = await read.send(as(ADMIN, 'owner'), B1, { version: 1 });
    expect(view).toMatchObject({ status: 'paid', balance: 0 });
    expect(jobs.completed).toEqual([B1]);
    expect(fees.entries).toEqual([{ bookingId: B1, invoiceId: expect.any(String), orgId: ORG, amount: 0, waived: true, completedAt: T1 }]);
    expect(invoices.events.map((e) => e.type)).toEqual(['InvoiceIssued']);
  });

  it('with a balance left, sending only issues it (the customer pays the rest)', async () => {
    quoteJob(150_000);
    await finish.execute(as(OP), B1, { version: 3 });
    expect(await read.send(as(ADMIN, 'admin'), B1, { version: 0 })).toMatchObject({ status: 'issued', balance: 350_000 });
    expect(jobs.completed).toEqual([]);
  });
});
