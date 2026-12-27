import { beforeEach, describe, expect, it } from 'vitest';
import { InMemoryBookings } from '../../../../test/fakes/booking.fakes.js';
import { Booking, type StatusChange } from '../domain/booking.js';
import { ReviewableBookings } from './reviewable-bookings.js';

const ORG = '0190a000-0000-7000-8000-0000000000aa';
const CUSTOMER = '0190a000-0000-7000-8000-000000000c01';
const now = new Date('2026-12-20T01:00:00Z');
const id = (n: number) => `0190a000-0000-7000-8000-${String(n).padStart(12, '0')}`;

let bookings: InMemoryBookings;
const put = (n: number, status: 'pending' | 'completed') => {
  const created = Booking.create({
    id: id(n),
    referenceNo: `SRN-2612-${String(n).padStart(4, '0')}`,
    customerId: CUSTOMER,
    orgId: ORG,
    services: [{ listingId: '0190a000-0000-7000-8000-0000000000d1', title: 'AC cleaning', quantity: 1, unitPrice: 150_000, hours: 1 }],
    startsAt: new Date('2026-12-21T03:00:00Z'),
    endsAt: new Date('2026-12-21T04:00:00Z'),
    allDay: false,
    adminFee: { amount: 5_000, waived: true },
    address: { address: 'Jl. Melati 12, Bekasi', lat: -6.24, lng: 106.99 },
    now,
  });
  bookings.rows.set(id(n), Booking.restore({ ...created.snapshot(), status }));
};
const change = (n: number, to: StatusChange['to'], at: string): StatusChange => ({
  id: `${n}-${to}`,
  from: null,
  to,
  actorKind: 'member',
  actorId: null,
  actorRole: null,
  reason: null,
  reasonCode: null,
  mediaId: null,
  at: new Date(at),
});

beforeEach(() => {
  bookings = new InMemoryBookings();
});

describe('bookings as reviews sees them (roadmap 11.1)', () => {
  it('a booking with its customer, business, service and when it became Completed', async () => {
    put(1, 'completed');
    bookings.history.set(id(1), [change(1, 'finished', '2026-12-21T05:00:00Z'), change(1, 'completed', '2026-12-21T06:00:00Z')]);
    expect(await new ReviewableBookings(bookings).get(id(1))).toEqual({
      id: id(1),
      orgId: ORG,
      customerId: CUSTOMER,
      status: 'completed',
      serviceTitle: 'AC cleaning',
      completedAt: new Date('2026-12-21T06:00:00Z'),
    });
  });

  it('no completion time before Completed; null for an unknown booking', async () => {
    put(2, 'pending');
    expect((await new ReviewableBookings(bookings).get(id(2)))?.completedAt).toBeNull();
    expect(await new ReviewableBookings(bookings).get(id(9))).toBeNull();
  });

  it('completion times of many bookings at once (Completed ones only)', async () => {
    put(1, 'completed');
    put(2, 'pending');
    bookings.history.set(id(1), [change(1, 'completed', '2026-12-21T06:00:00Z')]);
    const times = await new ReviewableBookings(bookings).completedAt([id(1), id(2)]);
    expect([...times]).toEqual([[id(1), new Date('2026-12-21T06:00:00Z')]]);
  });
});
