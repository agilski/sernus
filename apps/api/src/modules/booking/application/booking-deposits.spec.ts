import { beforeEach, describe, expect, it } from 'vitest';
import { FakeBookingCustomers, FakeBookingProviders, FakeBookingSlots, FakeReferenceCounter, InMemoryBookings, waivedFee } from '../../../../test/fakes/booking.fakes.js';
import { FakeUnitOfWork } from '../../../../test/fakes/scheduling.fakes.js';
import type { MemberContext } from '../../../shared/application/access/provider-policy.js';
import { ConflictError, NotFoundError, RuleViolationError } from '../../../shared/domain/errors.js';
import { Booking } from '../domain/booking.js';
import { BookingDeposits } from './booking-deposits.js';
import { BookingStore } from './booking-store.js';

const ORG = '0190a000-0000-7000-8000-0000000000aa';
const CUSTOMER = '0190a000-0000-7000-8000-000000000c01';
const B1 = '0190a000-0000-7000-8000-0000000000b1';
const owner: MemberContext = { userId: '0190a000-0000-7000-8000-000000000001', orgId: ORG, role: 'owner' };
const start = new Date('2027-01-10T01:00:00Z');
const hoursBefore = (h: number) => new Date(start.getTime() - h * 3_600_000);

let bookings: InMemoryBookings;
let slots: FakeBookingSlots;
let providers: FakeBookingProviders;
let deposits: BookingDeposits;
let customers: FakeBookingCustomers;
let now: Date;
let recorded: string[];

beforeEach(() => {
  bookings = new InMemoryBookings();
  slots = new FakeBookingSlots();
  providers = new FakeBookingProviders();
  recorded = [];
  now = hoursBefore(40);
  const uow = new FakeUnitOfWork();
  const store = new BookingStore(bookings, waivedFee, new FakeReferenceCounter(), { namesOf: async () => new Map() }, uow);
  customers = new FakeBookingCustomers();
  deposits = new BookingDeposits(store, bookings, slots, providers, uow, { now: () => now }, customers);
  const b = Booking.requestQuote({
    id: B1,
    referenceNo: 'SRN-2701-0001',
    customerId: CUSTOMER,
    orgId: ORG,
    listingId: null,
    title: 'Warehouse cooling',
    startsAt: hoursBefore(1),
    endsAt: hoursBefore(-23),
    address: { address: 'Jl. Melati 12, Bekasi', lat: -6.24, lng: 106.99 },
    brief: { custom: true, projectName: 'Warehouse cooling', startDate: '2027-01-10', days: 1, budget: null, questions: [], answers: {}, fileIds: [] },
    adminFee: { amount: 5_000, waived: true },
    now: hoursBefore(100),
  });
  b.sendQuote({
    actor: { kind: 'member', ...owner, assigned: false },
    now: hoursBefore(80),
    quote: { lines: [{ description: 'Ducting', qty: 1, unitPrice: 1_000_000 }], schedule: [{ date: '2027-01-10', start: '08:00', end: '17:00' }], deposit: { percent: 50 }, terms: { template: 'custom', body: 'No refunds.' }, expiresAt: hoursBefore(20) },
    time: { startsAt: start, endsAt: hoursBefore(-9) },
    latestExpiry: hoursBefore(8),
  });
  b.acceptQuote({ actor: { kind: 'customer', userId: CUSTOMER }, now: hoursBefore(50), revision: 1, latestDeposit: hoursBefore(8) });
  bookings.rows.set(B1, Booking.restore(b.snapshot()));
});

const status = () => bookings.rows.get(B1)!.snapshot().status;

describe('BookingDeposits (billing’s way in, 12.3)', () => {
  it('reads the deposit as billing needs it', async () => {
    expect(await deposits.of(B1)).toEqual({ bookingId: B1, orgId: ORG, customerId: CUSTOMER, status: 'deposit_due', amount: 500_000, dueBy: hoursBefore(26), proofWaiting: false, paidAt: null, latest: hoursBefore(8) });
    expect(await deposits.of('0190a000-0000-7000-8000-0000000000b9')).toBeNull();
  });

  it('a proof pauses the deadline and billing’s write runs in the same unit of work', async () => {
    await deposits.proofSubmitted(CUSTOMER, B1, async () => void recorded.push('payment'));
    expect(recorded).toEqual(['payment']);
    expect(await deposits.of(B1)).toMatchObject({ proofWaiting: true, dueBy: null });
    await expect(deposits.proofSubmitted('0190a000-0000-7000-8000-000000000c09', B1, async () => undefined)).rejects.toBeInstanceOf(NotFoundError);
  });

  it('confirmed → Booked by the Owner or an Admin', async () => {
    await deposits.proofSubmitted(CUSTOMER, B1, async () => undefined);
    const change = await deposits.confirmed(owner, B1, async () => void recorded.push('confirmed'));
    expect(change).toMatchObject({ id: B1, status: 'booked' });
    expect(recorded).toEqual(['confirmed']);
    await expect(deposits.confirmed({ ...owner, orgId: '0190a000-0000-7000-8000-0000000000bb' }, B1, async () => undefined)).rejects.toBeInstanceOf(NotFoundError);
  });

  it('rejected: due again; with no time left before the cap it cancels and frees the days', async () => {
    await deposits.proofSubmitted(CUSTOMER, B1, async () => undefined);
    expect(await deposits.rejected(owner, B1, async () => void recorded.push('rejected'))).toBe('due');
    expect(status()).toBe('deposit_due');
    await deposits.proofSubmitted(CUSTOMER, B1, async () => undefined);
    now = hoursBefore(8);
    expect(await deposits.rejected(owner, B1, async () => undefined)).toBe('cancelled');
    expect(status()).toBe('cancelled');
    expect(slots.released).toEqual([{ bookingId: B1, reason: 'auto_cancelled' }]);
  });
});

describe('a suspended business (13.3)', () => {
  it('no new proof is taken, and billing’s write does not run', async () => {
    providers.suspended.add(ORG);
    await expect(deposits.proofSubmitted(CUSTOMER, B1, async () => void recorded.push('payment'))).rejects.toMatchObject({ code: 'PROVIDER_SUSPENDED' });
    expect(recorded).toEqual([]);
    expect(await deposits.of(B1)).toMatchObject({ proofWaiting: false });
  });

  it('a proof waiting from before can still be confirmed, but rejecting it cancels the booking and frees the days', async () => {
    await deposits.proofSubmitted(CUSTOMER, B1, async () => undefined);
    providers.suspended.add(ORG);
    expect(await deposits.rejected(owner, B1, async () => void recorded.push('rejected'))).toBe('cancelled');
    expect(recorded).toEqual(['rejected']);
    expect(status()).toBe('cancelled');
    expect(slots.released).toEqual([{ bookingId: B1, reason: 'cancelled' }]);
    await expect(deposits.proofSubmitted(CUSTOMER, B1, async () => undefined)).rejects.toBeInstanceOf(RuleViolationError);
  });
});

describe('cancel after the deposit, with a refund (12.5)', () => {
  const paid = async () => {
    await deposits.proofSubmitted(CUSTOMER, B1, async () => undefined);
    await deposits.confirmed(owner, B1, async () => undefined);
    return bookings.rows.get(B1)!.snapshot().version;
  };

  it('the Owner or an Admin cancels; billing opens the refund in the same unit of work; the days are freed', async () => {
    const version = await paid();
    const opened: unknown[] = [];
    const change = await deposits.cancelWithRefund(owner, B1, { version, askedBy: 'customer', refund: { kind: 'partial', amount: 200_000 }, reason: 'Moved the date' }, async (refund) => void opened.push(refund));
    expect(change).toEqual({ id: B1, status: 'cancelled', version: version + 1, operatorMemberId: null });
    expect(opened).toEqual([{ bookingId: B1, orgId: ORG, customerId: CUSTOMER, deposit: 500_000, amount: 200_000, askedBy: 'customer', reason: 'Moved the date', by: owner.userId, now }]);
    expect(slots.released).toEqual([{ bookingId: B1, reason: 'cancelled' }]);
  });

  it('the provider asked: the whole deposit', async () => {
    const version = await paid();
    const opened: { amount: number }[] = [];
    await deposits.cancelWithRefund(owner, B1, { version, askedBy: 'provider', reason: 'Team sick' }, async (refund) => void opened.push(refund));
    expect(opened[0]!.amount).toBe(500_000);
  });

  it('an older version is a conflict; another business sees nothing; nothing is written', async () => {
    const version = await paid();
    await expect(deposits.cancelWithRefund(owner, B1, { version: version - 1, askedBy: 'provider', reason: 'x' }, async () => undefined)).rejects.toBeInstanceOf(ConflictError);
    await expect(deposits.cancelWithRefund({ ...owner, orgId: '0190a000-0000-7000-8000-0000000000bb' }, B1, { version, askedBy: 'provider', reason: 'x' }, async () => undefined)).rejects.toBeInstanceOf(NotFoundError);
    expect(status()).toBe('booked');
    expect(slots.released).toEqual([]);
  });
});

describe('a banned customer (13.3)', () => {
  it('sends no new deposit proof (the deposit is being cancelled), and billing’s write does not run', async () => {
    customers.banned.add(CUSTOMER);
    await expect(deposits.proofSubmitted(CUSTOMER, B1, async () => void recorded.push('payment'))).rejects.toMatchObject({ code: 'CUSTOMER_BANNED' });
    expect(recorded).toEqual([]);
  });
});
