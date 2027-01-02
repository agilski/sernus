import { beforeEach, describe, expect, it } from 'vitest';
import type { SendQuoteRequest } from '@sernus/contracts';
import { FakeBookingCustomers, FakeBookingProviders, FakeBookingSlots, FakeReferenceCounter, InMemoryBookings, waivedFee } from '../../../../test/fakes/booking.fakes.js';
import { FakeUnitOfWork } from '../../../../test/fakes/scheduling.fakes.js';
import type { MemberContext } from '../../../shared/application/access/provider-policy.js';
import { ConflictError, ForbiddenError, NotFoundError, RuleViolationError } from '../../../shared/domain/errors.js';
import { Booking } from '../domain/booking.js';
import { BookingStore } from './booking-store.js';
import type { BookingTeamTime, SavedTermsStore } from './ports/booking-sources.port.js';
import { AcceptQuoteUseCase, QuoteTermsUseCase, SendQuoteUseCase } from './quotes.use-case.js';
import { QUOTE_TERMS_TEMPLATES } from './quote-terms-templates.js';

const ORG = '0190a000-0000-7000-8000-0000000000aa';
const CUSTOMER = '0190a000-0000-7000-8000-000000000c01';
const B1 = '0190a000-0000-7000-8000-0000000000b1';
const admin: MemberContext = { userId: '0190a000-0000-7000-8000-000000000002', orgId: ORG, role: 'admin' };
const operator: MemberContext = { ...admin, userId: '0190a000-0000-7000-8000-000000000003', role: 'operator' };
const otherAdmin: MemberContext = { ...admin, orgId: '0190a000-0000-7000-8000-0000000000bb' };

// Now: Sat 2 Jan 2027 10:00 WIB. The request is for 9–10 Jan.
let now = new Date('2027-01-02T03:00:00Z');
let bookings: InMemoryBookings;
let providers: FakeBookingProviders;
let busy: string[];
let asked: { orgId: string; days: { date: string; start: Date; end: Date }[] }[];
let saved: Map<string, { body: string; updatedAt: Date; updatedBy: string }>;
let send: SendQuoteUseCase;
let terms: QuoteTermsUseCase;
let slots: FakeBookingSlots;
let accept: AcceptQuoteUseCase;
let customers: FakeBookingCustomers;

beforeEach(() => {
  now = new Date('2027-01-02T03:00:00Z');
  bookings = new InMemoryBookings();
  providers = new FakeBookingProviders();
  providers.summaries.set(ORG, { name: 'AC Teknik Jaya', timeZone: 'Asia/Jakarta' });
  busy = [];
  asked = [];
  saved = new Map();
  const teamTime: BookingTeamTime = {
    busyDates: async (orgId, days) => {
      asked.push({ orgId, days: [...days] });
      return days.map((d) => d.date).filter((d) => busy.includes(d));
    },
  };
  const savedTerms: SavedTermsStore = {
    get: async (orgId) => saved.get(orgId) ?? null,
    save: async (orgId, body, by, at) => void saved.set(orgId, { body, updatedAt: at, updatedBy: by }),
  };
  const uow = new FakeUnitOfWork();
  const clock = { now: () => now };
  const store = new BookingStore(bookings, waivedFee, new FakeReferenceCounter(), { namesOf: async () => new Map() }, uow);
  send = new SendQuoteUseCase(store, providers, teamTime, savedTerms, uow, clock);
  terms = new QuoteTermsUseCase(savedTerms, clock);
  slots = new FakeBookingSlots();
  customers = new FakeBookingCustomers();
  accept = new AcceptQuoteUseCase(store, providers, slots, uow, clock, customers);

  const b = Booking.requestQuote({
    id: B1,
    referenceNo: 'SRN-2701-0001',
    customerId: CUSTOMER,
    orgId: ORG,
    listingId: null,
    title: 'Warehouse cooling',
    startsAt: new Date('2027-01-08T17:00:00Z'),
    endsAt: new Date('2027-01-10T17:00:00Z'),
    address: { address: 'Jl. Melati 12, Bekasi', lat: -6.24, lng: 106.99 },
    brief: { custom: true, projectName: 'Warehouse cooling', startDate: '2027-01-09', days: 2, budget: null, questions: [], answers: {}, fileIds: [] },
    adminFee: { amount: 5_000, waived: false },
    now: new Date('2027-01-01T03:00:00Z'),
  });
  bookings.rows.set(B1, Booking.restore(b.snapshot()));
});

const body = (o: Partial<SendQuoteRequest> = {}): SendQuoteRequest => ({
  version: 0,
  lines: [{ description: 'Ducting and 4 units', qty: 1, unitPrice: 9_000_000 }],
  schedule: [
    { date: '2027-01-11', start: '08:00', end: '17:00' },
    { date: '2027-01-12', start: '09:00', end: '15:30' },
  ],
  deposit: { percent: 30 },
  terms: { template: 'standard', body: 'Full refund until 7 days before.' },
  expiresAt: '2027-01-05T03:00:00.000Z',
  saveTerms: false,
  ...o,
});

const codeOf = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    if (e instanceof RuleViolationError) return e.code;
    if (e instanceof NotFoundError) return 'NOT_FOUND';
    if (e instanceof ForbiddenError) return 'FORBIDDEN';
    if (e instanceof ConflictError) return 'CONFLICT';
    throw e;
  }
  return 'no error';
};

describe('Send quote (12.2)', () => {
  it('sends the quote on the provider’s calendar: the booking takes its days and total, the deposit rounds up to Rp 1.000', async () => {
    const sent = await send.execute(admin, B1, body());
    expect(sent).toMatchObject({ id: B1, status: 'quote_sent', version: 1, operatorMemberId: null, busyDates: [] });
    expect(sent.quote).toMatchObject({
      revision: 1,
      subtotal: 9_000_000,
      adminFeeCharged: 5_000,
      total: 9_005_000,
      deposit: { percent: 30, amount: 2_702_000 },
      schedule: body().schedule,
      expiresAt: '2027-01-05T03:00:00.000Z',
      sentAt: now.toISOString(),
    });
    // 11 Jan 08:00 WIB to 12 Jan 15:30 WIB.
    expect(bookings.rows.get(B1)!.snapshot()).toMatchObject({ startsAt: new Date('2027-01-11T01:00:00Z'), endsAt: new Date('2027-01-12T08:30:00Z'), total: 9_005_000 });
  });

  it('warns about days nobody who takes jobs is free; it is still sent', async () => {
    busy = ['2027-01-12'];
    const sent = await send.execute(admin, B1, body());
    expect(sent).toMatchObject({ status: 'quote_sent', busyDates: ['2027-01-12'] });
    expect(asked).toEqual([
      {
        orgId: ORG,
        days: [
          { date: '2027-01-11', start: new Date('2027-01-11T01:00:00Z'), end: new Date('2027-01-11T10:00:00Z') },
          { date: '2027-01-12', start: new Date('2027-01-12T02:00:00Z'), end: new Date('2027-01-12T08:30:00Z') },
        ],
      },
    ]);
  });

  it('the expiry may be at most 6 hours before the first day’s 00:00', async () => {
    const latest = '2027-01-10T11:00:00.000Z'; // 11 Jan 00:00 WIB − 6 h
    expect(await codeOf(send.execute(admin, B1, body({ expiresAt: '2027-01-10T11:00:00.001Z' })))).toBe('QUOTE_EXPIRY_INVALID');
    expect(await codeOf(send.execute(admin, B1, body({ expiresAt: latest })))).toBe('no error');
  });

  it('days from today up to 180 days ahead', async () => {
    expect(await codeOf(send.execute(admin, B1, body({ schedule: [{ date: '2027-01-01', start: '08:00', end: '17:00' }] })))).toBe('QUOTE_SCHEDULE_INVALID');
    expect(await codeOf(send.execute(admin, B1, body({ schedule: [{ date: '2027-07-02', start: '08:00', end: '17:00' }] })))).toBe('QUOTE_SCHEDULE_INVALID');
    expect(await codeOf(send.execute(admin, B1, body({ schedule: [{ date: '2027-07-01', start: '08:00', end: '17:00' }] })))).toBe('no error');
  });

  it('a revision after the first: the next version, the latest replaces it', async () => {
    await send.execute(admin, B1, body());
    const revised = await send.execute(admin, B1, body({ version: 1, deposit: null, lines: [{ description: 'Ducting only', qty: 1, unitPrice: 4_000_000 }] }));
    expect(revised).toMatchObject({ version: 2, quote: { revision: 2, total: 4_005_000, deposit: null } });
  });

  it('only the business’s Owner or Admins, with the version they saw', async () => {
    expect(await codeOf(send.execute(operator, B1, body()))).toBe('FORBIDDEN');
    expect(await codeOf(send.execute(otherAdmin, B1, body()))).toBe('NOT_FOUND');
    expect(await codeOf(send.execute(admin, B1, body({ version: 4 })))).toBe('CONFLICT');
  });

  it('saveTerms replaces the business’s saved terms with this text', async () => {
    saved.set(ORG, { body: 'Old terms', updatedAt: new Date(0), updatedBy: admin.userId });
    await send.execute(admin, B1, body({ saveTerms: true, terms: { template: 'custom', body: 'Our own terms.' } }));
    expect(saved.get(ORG)).toEqual({ body: 'Our own terms.', updatedAt: now, updatedBy: admin.userId });
  });
});

describe('Terms options (12.2)', () => {
  it('the three templates and the saved slot', async () => {
    expect(await terms.options(admin)).toEqual({ templates: QUOTE_TERMS_TEMPLATES, saved: null });
    expect(QUOTE_TERMS_TEMPLATES.map((t) => t.template)).toEqual(['flexible', 'standard', 'strict']);
    await terms.save(admin, { body: 'Our terms' });
    expect(await terms.options(admin)).toEqual({ templates: QUOTE_TERMS_TEMPLATES, saved: { body: 'Our terms', updatedAt: now.toISOString() } });
  });

  it('operators can’t save terms', async () => {
    expect(await codeOf(terms.save(operator, { body: 'Mine' }))).toBe('FORBIDDEN');
    expect(await codeOf(terms.options(operator))).toBe('FORBIDDEN');
  });
});

describe('Accept a quote (12.3)', () => {
  const ana = { userId: CUSTOMER, kind: 'customer' as const, sessionId: 's1' };
  const sentQuote = async (o: Partial<SendQuoteRequest> = {}) => {
    await send.execute(admin, B1, body(o));
    now = new Date('2027-01-03T03:00:00Z');
  };

  it('with a deposit: holds each day at the quote’s times and answers Deposit due with the amount and deadline (24 hours)', async () => {
    await sentQuote();
    const res = await accept.execute(ana, B1, { version: 1, revision: 1, termsAccepted: true });
    expect(res).toEqual({ id: B1, status: 'deposit_due', version: 2, operatorMemberId: null, deposit: { amount: 2_702_000, balance: 6_303_000, dueBy: '2027-01-04T03:00:00.000Z', proofWaiting: false, paidAt: null } });
    expect(slots.heldDays).toEqual([
      {
        bookingId: B1,
        orgId: ORG,
        days: [
          { date: '2027-01-11', start: new Date('2027-01-11T01:00:00Z'), end: new Date('2027-01-11T10:00:00Z') },
          { date: '2027-01-12', start: new Date('2027-01-12T02:00:00Z'), end: new Date('2027-01-12T08:30:00Z') },
        ],
      },
    ]);
    // Capped at 6 hours before the first day's 00:00 (provider's calendar).
    expect(bookings.rows.get(B1)!.snapshot().deposit).toMatchObject({ latest: new Date('2027-01-10T11:00:00Z') });
  });

  it('without a deposit: Booked', async () => {
    await sentQuote({ deposit: null });
    expect(await accept.execute(ana, B1, { version: 1, revision: 1, termsAccepted: true })).toMatchObject({ status: 'booked', deposit: null });
  });

  it('a day nobody is free: refused with those days, nothing changes', async () => {
    await sentQuote();
    slots.takenDays = ['2027-01-12'];
    await expect(accept.execute(ana, B1, { version: 1, revision: 1, termsAccepted: true })).rejects.toMatchObject({ code: 'QUOTE_DAYS_TAKEN', details: { dates: ['2027-01-12'] } });
    expect(bookings.rows.get(B1)!.snapshot()).toMatchObject({ status: 'quote_sent', version: 1 });
  });

  it('an older revision, someone else’s booking or a stale screen: refused before holding anything', async () => {
    await sentQuote();
    await expect(accept.execute(ana, B1, { version: 1, revision: 2, termsAccepted: true })).rejects.toMatchObject({ code: 'QUOTE_REVISION_STALE' });
    await expect(accept.execute({ userId: '0190a000-0000-7000-8000-000000000c09', kind: 'customer', sessionId: 's2' }, B1, { version: 1, revision: 1, termsAccepted: true })).rejects.toBeInstanceOf(NotFoundError);
    await expect(accept.execute(ana, B1, { version: 0, revision: 1, termsAccepted: true })).rejects.toBeInstanceOf(ConflictError);
    expect(slots.heldDays).toEqual([]);
  });
});

describe('A suspended business (13.3)', () => {
  it('can’t send a quote, and its customer can’t accept one', async () => {
    providers.suspended.add(ORG);
    await expect(send.execute(admin, B1, body())).rejects.toMatchObject({ code: 'PROVIDER_SUSPENDED' });
    providers.suspended.delete(ORG);
    await send.execute(admin, B1, body());
    now = new Date('2027-01-03T03:00:00Z');
    providers.suspended.add(ORG);
    await expect(accept.execute({ userId: CUSTOMER, kind: 'customer', sessionId: 's1' }, B1, { version: 1, revision: 1, termsAccepted: true })).rejects.toMatchObject({ code: 'PROVIDER_SUSPENDED' });
    expect(bookings.rows.get(B1)!.snapshot().status).toBe('quote_sent');
  });
});

describe('A banned customer (13.3)', () => {
  it('can’t accept a quote (it is being cancelled)', async () => {
    await send.execute(admin, B1, body());
    now = new Date('2027-01-03T03:00:00Z');
    customers.banned.add(CUSTOMER);
    await expect(accept.execute({ userId: CUSTOMER, kind: 'customer', sessionId: 's1' }, B1, { version: 1, revision: 1, termsAccepted: true })).rejects.toMatchObject({ code: 'CUSTOMER_BANNED' });
    expect(bookings.rows.get(B1)!.snapshot().status).toBe('quote_sent');
  });
});
