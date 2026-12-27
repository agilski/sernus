import { describe, expect, it } from 'vitest';
import { FakeReferenceCounter, InMemoryBookings, waivedFee } from '../../../../test/fakes/booking.fakes.js';
import { FakeUnitOfWork } from '../../../../test/fakes/scheduling.fakes.js';
import { ConflictError, NotFoundError } from '../../../shared/domain/errors.js';
import { Booking } from '../domain/booking.js';
import { BookingJobs } from './booking-jobs.js';
import { BookingStore } from './booking-store.js';

const ORG = '0190a000-0000-7000-8000-0000000000aa';
const B1 = '0190a000-0000-7000-8000-0000000000b1';
const start = new Date('2026-12-20T03:00:00Z');

const setup = (withRequest = false) => {
  const bookings = new InMemoryBookings();
  const b = Booking.create({
    id: B1,
    referenceNo: 'SRN-2612-0001',
    customerId: '0190a000-0000-7000-8000-000000000c01',
    orgId: ORG,
    services: [{ listingId: '0190a000-0000-7000-8000-0000000000d1', title: 'AC cleaning', quantity: 1, unitPrice: 150_000, hours: 1 }],
    startsAt: start,
    endsAt: new Date(start.getTime() + 3_600_000),
    allDay: false,
    adminFee: { amount: 5_000, waived: true },
    address: { address: 'Jl. Melati 12, Bekasi', lat: -6.24, lng: 106.99 },
    now: new Date('2026-12-18T03:00:00Z'),
  });
  const later = { startsAt: new Date(start.getTime() + 4 * 3_600_000), endsAt: new Date(start.getTime() + 5 * 3_600_000), allDay: false };
  const reschedule = withRequest
    ? { id: 'r1', ...later, status: 'pending' as const, requestedBy: 'c', requestedAt: start, answerBy: start, decidedBy: null, decidedAt: null, reason: null }
    : null;
  bookings.rows.set(B1, Booking.restore({ ...b.snapshot(), reschedule }));
  const store = new BookingStore(bookings, waivedFee, new FakeReferenceCounter(), { namesOf: async () => new Map() }, new FakeUnitOfWork());
  return new BookingJobs(store, bookings);
};

describe('BookingJobs (what dispatch reads)', () => {
  it('a booking of this business with its type (12.4), status, version and time', async () => {
    expect(await setup().job(B1, ORG)).toEqual({ id: B1, orgId: ORG, type: 'standard', status: 'pending', version: 0, startsAt: start, endsAt: new Date(start.getTime() + 3_600_000), allDay: false, reschedule: null });
  });

  it('the time a waiting reschedule request asks for (the accept picker)', async () => {
    expect((await setup(true).job(B1, ORG)).reschedule).toEqual({ startsAt: new Date(start.getTime() + 4 * 3_600_000), endsAt: new Date(start.getTime() + 5 * 3_600_000), allDay: false });
  });

  it('another business’s booking is not found; an older version on screen is a 409', async () => {
    const jobs = setup();
    await expect(jobs.job(B1, '0190a000-0000-7000-8000-0000000000bb')).rejects.toBeInstanceOf(NotFoundError);
    await expect(jobs.job(B1, '0190a000-0000-7000-8000-0000000000bb', 0)).rejects.toBeInstanceOf(NotFoundError);
    await expect(jobs.job(B1, ORG, 2)).rejects.toBeInstanceOf(ConflictError);
  });

  it('statuses of several bookings, unknown ones left out', async () => {
    expect(await setup().statuses([B1, '0190a000-0000-7000-8000-0000000000b9'])).toEqual(new Map([[B1, 'pending']]));
  });
});
