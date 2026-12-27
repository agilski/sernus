import { beforeEach, describe, expect, it } from 'vitest';
import { InMemoryBookings } from '../../../../test/fakes/booking.fakes.js';
import { Booking } from '../domain/booking.js';
import { BookingCards } from './booking-cards.js';

const ORG = '0190a000-0000-7000-8000-0000000000aa';
const CUSTOMER = '0190a000-0000-7000-8000-000000000c01';
const now = new Date('2026-12-20T01:00:00Z');
const id = (n: number) => `0190a000-0000-7000-8000-${String(n).padStart(12, '0')}`;

let bookings: InMemoryBookings;
const put = (n: number) => {
  const b = Booking.create({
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
  bookings.rows.set(id(n), b);
  return b;
};

beforeEach(() => {
  bookings = new InMemoryBookings();
});

describe('booking cards for chat (roadmap 7.2)', () => {
  it('each booking as its card shows it now, with its customer and business; unknown ones left out', async () => {
    put(1);
    const cards = await new BookingCards(bookings).cardsOf([id(1), id(1), id(9)]);
    expect([...cards.keys()]).toEqual([id(1)]);
    expect(cards.get(id(1))).toEqual({
      customerId: CUSTOMER,
      orgId: ORG,
      card: {
        id: id(1),
        referenceNo: 'SRN-2612-0001',
        serviceTitle: 'AC cleaning',
        status: 'pending',
        startsAt: '2026-12-21T03:00:00.000Z',
        endsAt: '2026-12-21T04:00:00.000Z',
        allDay: false,
      },
    });
  });

  it("the open booking: the customer's booking going with the business, else null", async () => {
    const cards = new BookingCards(bookings);
    expect(await cards.openWith(CUSTOMER, ORG)).toBeNull();
    put(1);
    expect((await cards.openWith(CUSTOMER, ORG))?.id).toBe(id(1));
  });

  it("the provider profile's ongoing service: what, when and where it stands (15.2)", async () => {
    const cards = new BookingCards(bookings);
    expect(await cards.ongoingService(CUSTOMER, ORG)).toBeNull();
    put(1);
    expect(await cards.ongoingService(CUSTOMER, ORG)).toEqual({
      bookingId: id(1),
      type: 'standard',
      serviceTitle: 'AC cleaning',
      status: 'pending',
      scheduledAt: '2026-12-21T03:00:00.000Z',
      allDay: false,
    });
    expect(await cards.ongoingService(CUSTOMER, '0190a000-0000-7000-8000-0000000000ab')).toBeNull();
  });
});
