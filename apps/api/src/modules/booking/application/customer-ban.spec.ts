import { beforeEach, describe, expect, it } from 'vitest';
import { FakeBookingCustomers, FakeBookingSlots, FakeReferenceCounter, InMemoryBookings, waivedFee } from '../../../../test/fakes/booking.fakes.js';
import { FakeUnitOfWork } from '../../../../test/fakes/scheduling.fakes.js';
import { Booking } from '../domain/booking.js';
import { BookingStore } from './booking-store.js';
import { CancelForBanUseCase } from './customer-ban.js';

const start = new Date('2026-12-20T03:00:00Z');
const CUSTOMER = '0190a000-0000-7000-8000-0000000c0001';
const OTHER = '0190a000-0000-7000-8000-0000000c0002';
const id = (n: number) => `0190a000-0000-7000-8000-0000000000${String(n).padStart(2, '0')}`;
const now = new Date(start.getTime() - 5 * 3_600_000);

let bookings: InMemoryBookings;
let slots: FakeBookingSlots;
let customers: FakeBookingCustomers;
let cancel: CancelForBanUseCase;

const seed = (n: number, status: 'pending' | 'booked' | 'quote_requested', customerId = CUSTOMER) => {
  const b = Booking.create({
    id: id(n),
    referenceNo: `SRN-2612-00${String(n).padStart(2, '0')}`,
    customerId,
    orgId: '0190a000-0000-7000-8000-0000000000aa',
    services: [{ listingId: '0190a000-0000-7000-8000-0000000000d1', title: 'AC cleaning', quantity: 1, unitPrice: 150_000, hours: 1 }],
    startsAt: start,
    endsAt: new Date(start.getTime() + 3_600_000),
    allDay: false,
    adminFee: { amount: 5_000, waived: true },
    address: { address: 'Jl. Melati 12, Bekasi', lat: -6.24, lng: 106.99 },
    now: new Date(start.getTime() - 48 * 3_600_000),
  });
  bookings.rows.set(id(n), Booking.restore({ ...b.snapshot(), status, ...(status === 'quote_requested' ? { type: 'quote' as const } : {}) }));
};
const statusOf = (n: number) => bookings.rows.get(id(n))!.snapshot().status;

beforeEach(() => {
  bookings = new InMemoryBookings();
  slots = new FakeBookingSlots();
  customers = new FakeBookingCustomers();
  customers.banned.add(CUSTOMER);
  const uow = new FakeUnitOfWork();
  const store = new BookingStore(bookings, waivedFee, new FakeReferenceCounter(), { namesOf: async () => new Map() }, uow);
  cancel = new CancelForBanUseCase(store, bookings, customers, slots, uow, { now: () => now });
});

describe('Sernus banned the customer (13.3)', () => {
  it('cancels their Pending bookings and quote requests and frees the time; booked work and other customers stay', async () => {
    seed(1, 'pending');
    seed(2, 'quote_requested');
    seed(3, 'booked');
    seed(4, 'pending', OTHER);
    expect(await cancel.execute(CUSTOMER)).toBe(2);
    expect([statusOf(1), statusOf(2), statusOf(3), statusOf(4)]).toEqual(['cancelled', 'cancelled', 'booked', 'pending']);
    expect(slots.released).toEqual([
      { bookingId: id(1), reason: 'cancelled' },
      { bookingId: id(2), reason: 'cancelled' },
    ]);
  });

  it('does nothing once unbanned (a late event), and nothing twice', async () => {
    seed(1, 'pending');
    customers.banned.clear();
    expect(await cancel.execute(CUSTOMER)).toBe(0);
    customers.banned.add(CUSTOMER);
    expect(await cancel.execute(CUSTOMER)).toBe(1);
    expect(await cancel.execute(CUSTOMER)).toBe(0);
  });
});
