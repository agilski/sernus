import { beforeEach, describe, expect, it } from 'vitest';
import type { ProviderMemberRole } from '@sernus/contracts';
import { FakeBookingSlots, FakeReferenceCounter, InMemoryBookings, waivedFee } from '../../../../test/fakes/booking.fakes.js';
import { FakeUnitOfWork } from '../../../../test/fakes/scheduling.fakes.js';
import { ConflictError, ForbiddenError, NotFoundError, RuleViolationError } from '../../../shared/domain/errors.js';
import { Booking } from '../domain/booking.js';
import { BookingStore } from './booking-store.js';
import { CustomerCancelBookingUseCase, ProviderCancelBookingUseCase } from './cancel-booking.use-case.js';

const ORG = '0190a000-0000-7000-8000-0000000000aa';
const B1 = '0190a000-0000-7000-8000-0000000000b1';
const CUSTOMER = '0190a000-0000-7000-8000-000000000c01';
const start = new Date('2026-12-20T03:00:00Z');
const hoursBefore = (h: number) => new Date(start.getTime() - h * 3_600_000);
const member = (role: ProviderMemberRole, orgId = ORG) => ({ userId: `0190a000-0000-7000-8000-00000000000${role.length}`, orgId, role });
const customer = (userId = CUSTOMER) => ({ userId, kind: 'customer' as const, sessionId: '0190a000-0000-7000-8000-000000000501' });

let bookings: InMemoryBookings;
let slots: FakeBookingSlots;
let uow: FakeUnitOfWork;
let now: Date;
let byCustomer: CustomerCancelBookingUseCase;
let byProvider: ProviderCancelBookingUseCase;

const put = (status: 'pending' | 'booked' | 'on_the_way', version = status === 'pending' ? 0 : 1) => {
  const b = Booking.create({
    id: B1,
    referenceNo: 'SRN-2612-0001',
    customerId: CUSTOMER,
    orgId: ORG,
    services: [{ listingId: '0190a000-0000-7000-8000-0000000000d1', title: 'AC cleaning', quantity: 1, unitPrice: 150_000, hours: 1 }],
    startsAt: start,
    endsAt: new Date(start.getTime() + 3_600_000),
    allDay: false,
    adminFee: { amount: 5_000, waived: true },
    address: { address: 'Jl. Melati 12, Bekasi', lat: -6.24, lng: 106.99 },
    now: hoursBefore(48),
  });
  bookings.rows.set(B1, Booking.restore({ ...b.snapshot(), status, version }));
};
const row = () => bookings.rows.get(B1)!.snapshot();
const codeOf = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return e instanceof RuleViolationError ? e.code : (e as Error).constructor.name;
  }
  return 'no error';
};

beforeEach(() => {
  bookings = new InMemoryBookings();
  slots = new FakeBookingSlots();
  uow = new FakeUnitOfWork();
  now = hoursBefore(24);
  const store = new BookingStore(bookings, waivedFee, new FakeReferenceCounter(), { namesOf: async () => new Map() }, uow);
  const clock = { now: () => now };
  byCustomer = new CustomerCancelBookingUseCase(store, slots, uow, clock);
  byProvider = new ProviderCancelBookingUseCase(store, slots, uow, clock);
});

describe('A customer cancels (RC-07)', () => {
  it('Pending or Booked, with a picked reason: Cancelled, the slot released in the same unit of work', async () => {
    for (const status of ['pending', 'booked'] as const) {
      put(status);
      slots.released = [];
      const version = row().version;
      expect(await byCustomer.execute(customer(), B1, { version, reason: 'changed_plans' })).toEqual({ id: B1, status: 'cancelled', version: version + 1, operatorMemberId: null });
      expect(slots.released).toEqual([{ bookingId: B1, reason: 'cancelled' }]);
      expect(bookings.announced.at(-1)).toMatchObject({ payload: { from: status, to: 'cancelled', cancellation: 'by_customer' } });
    }
    expect(uow.runs).toBe(2);
  });

  it('someone else’s booking is not found; an older version is a 409', async () => {
    put('booked');
    expect(await codeOf(byCustomer.execute(customer('0190a000-0000-7000-8000-000000000c02'), B1, { version: 1, reason: 'other' }))).toBe('NotFoundError');
    expect(await codeOf(byCustomer.execute(customer(), B1, { version: 0, reason: 'other' }))).toBe('ConflictError');
    expect(row().status).toBe('booked');
  });

  it('locked within 2 hours of the start and from On the way (RC-06); nothing is released', async () => {
    put('booked');
    now = hoursBefore(2);
    expect(await codeOf(byCustomer.execute(customer(), B1, { version: 1, reason: 'changed_plans' }))).toBe('BOOKING_LOCKED');
    now = hoursBefore(24);
    put('on_the_way', 2);
    expect(await codeOf(byCustomer.execute(customer(), B1, { version: 2, reason: 'changed_plans' }))).toBe('INVALID_TRANSITION');
    expect(slots.released).toEqual([]);
  });
});

describe('The Owner or an Admin cancels (RC-09)', () => {
  it('a Booked booking, with their reason: Cancelled by provider, the slot released', async () => {
    put('booked');
    expect(await byProvider.execute(member('admin'), B1, { version: 1, reason: 'Operator sick' })).toMatchObject({ status: 'cancelled', version: 2 });
    expect(slots.released).toEqual([{ bookingId: B1, reason: 'cancelled' }]);
    expect(bookings.announced.at(-1)).toMatchObject({ payload: { cancellation: 'by_provider', actorRole: 'admin' } });
  });

  it('a Pending one is declined instead; an Operator may not; another business’s is not found', async () => {
    put('pending');
    expect(await codeOf(byProvider.execute(member('owner'), B1, { version: 0, reason: 'Busy' }))).toBe('USE_DECLINE');
    put('booked');
    await expect(byProvider.execute(member('operator'), B1, { version: 1, reason: 'Busy' })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(byProvider.execute(member('owner', '0190a000-0000-7000-8000-0000000000bb'), B1, { version: 1, reason: 'Busy' })).rejects.toBeInstanceOf(NotFoundError);
    bookings.stale = true;
    await expect(byProvider.execute(member('owner'), B1, { version: 1, reason: 'Busy' })).rejects.toBeInstanceOf(ConflictError);
    expect(slots.released).toEqual([]);
  });
});
