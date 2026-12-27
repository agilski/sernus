import { beforeEach, describe, expect, it } from 'vitest';
import { FakeBookingProviders, FakeBookingSlots, FakeReferenceCounter, InMemoryBookings, waivedFee } from '../../../../test/fakes/booking.fakes.js';
import { FakeUnitOfWork } from '../../../../test/fakes/scheduling.fakes.js';
import { Booking } from '../domain/booking.js';
import { BookingStore } from './booking-store.js';
import { CancelForSuspensionUseCase } from './provider-suspension.js';

const start = new Date('2026-12-20T03:00:00Z');
const ORG = '0190a000-0000-7000-8000-0000000000aa';
const OTHER = '0190a000-0000-7000-8000-0000000000bb';
const id = (n: number) => `0190a000-0000-7000-8000-0000000000${String(n).padStart(2, '0')}`;
const now = new Date(start.getTime() - 5 * 3_600_000);

let bookings: InMemoryBookings;
let slots: FakeBookingSlots;
let providers: FakeBookingProviders;
let cancel: CancelForSuspensionUseCase;

const seed = (n: number, status: 'pending' | 'booked' | 'quote_requested' | 'deposit_due', orgId = ORG, proofAt: Date | null = null) => {
  const b = Booking.create({
    id: id(n),
    referenceNo: `SRN-2612-00${String(n).padStart(2, '0')}`,
    customerId: `0190a000-0000-7000-8000-0000000c00${String(n).padStart(2, '0')}`,
    orgId,
    services: [{ listingId: '0190a000-0000-7000-8000-0000000000d1', title: 'AC cleaning', quantity: 1, unitPrice: 150_000, hours: 1 }],
    startsAt: start,
    endsAt: new Date(start.getTime() + 3_600_000),
    allDay: false,
    adminFee: { amount: 5_000, waived: true },
    address: { address: 'Jl. Melati 12, Bekasi', lat: -6.24, lng: 106.99 },
    now: new Date(start.getTime() - 48 * 3_600_000),
  });
  const quote = status === 'quote_requested' || status === 'deposit_due';
  bookings.rows.set(
    id(n),
    Booking.restore({
      ...b.snapshot(),
      status,
      ...(quote ? { type: 'quote' as const } : {}),
      deposit: status === 'deposit_due' ? { amount: 45_000, dueBy: start, latest: start, proofAt, paidAt: null } : null,
    }),
  );
};
const statusOf = (n: number) => bookings.rows.get(id(n))!.snapshot().status;

beforeEach(() => {
  bookings = new InMemoryBookings();
  slots = new FakeBookingSlots();
  providers = new FakeBookingProviders();
  providers.suspended.add(ORG);
  const uow = new FakeUnitOfWork();
  const store = new BookingStore(bookings, waivedFee, new FakeReferenceCounter(), { namesOf: async () => new Map() }, uow);
  cancel = new CancelForSuspensionUseCase(store, bookings, providers, slots, uow, { now: () => now });
});

describe('Sernus suspended the business (13.3)', () => {
  it('cancels its unconfirmed bookings and frees their time; confirmed ones, a deposit proof waiting and other businesses stay', async () => {
    seed(1, 'pending');
    seed(2, 'quote_requested');
    seed(3, 'deposit_due');
    seed(4, 'booked');
    seed(5, 'deposit_due', ORG, new Date(start.getTime() - 10 * 3_600_000));
    seed(6, 'pending', OTHER);
    expect(await cancel.execute(ORG)).toBe(3);
    expect([1, 2, 3, 4, 5, 6].map(statusOf)).toEqual(['cancelled', 'cancelled', 'cancelled', 'booked', 'deposit_due', 'pending']);
    expect(slots.released).toEqual([1, 2, 3].map((n) => ({ bookingId: id(n), reason: 'cancelled' })));
  });

  it('runs again without doing anything twice (delivery is at least once)', async () => {
    seed(1, 'pending');
    await cancel.execute(ORG);
    expect(await cancel.execute(ORG)).toBe(0);
    expect(slots.released).toHaveLength(1);
  });

  it('does nothing once Sernus reinstated it (the event arrived late)', async () => {
    seed(1, 'pending');
    providers.suspended.delete(ORG);
    expect(await cancel.execute(ORG)).toBe(0);
    expect(statusOf(1)).toBe('pending');
  });
});
