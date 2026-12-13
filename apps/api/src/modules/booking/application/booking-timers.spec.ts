import { beforeEach, describe, expect, it } from 'vitest';
import { FakeBookingSlots, FakeBookingTimerQueue, FakeReferenceCounter, InMemoryBookings, waivedFee } from '../../../../test/fakes/booking.fakes.js';
import { FakeUnitOfWork } from '../../../../test/fakes/scheduling.fakes.js';
import { ConflictError } from '../../../shared/domain/errors.js';
import { Booking } from '../domain/booking.js';
import { BookingStore } from './booking-store.js';
import { AutoCancelBookingUseCase, RemindPendingBookingUseCase, ScheduleBookingTimersUseCase, SweepPendingBookingsUseCase } from './booking-timers.use-case.js';

const start = new Date('2026-12-20T03:00:00Z');
const hoursBefore = (h: number) => new Date(start.getTime() - h * 3_600_000);
const ORG = '0190a000-0000-7000-8000-0000000000aa';

let bookings: InMemoryBookings;
let slots: FakeBookingSlots;
let uow: FakeUnitOfWork;
let store: BookingStore;
let now: Date;
const clock = { now: () => now };

const seed = (id: string, o: { startsAt?: Date; customerId?: string } = {}) => {
  const startsAt = o.startsAt ?? start;
  const b = Booking.create({
    id,
    referenceNo: 'SRN-2612-0001',
    customerId: o.customerId ?? `0190a000-0000-7000-8000-${id.slice(-12)}`,
    orgId: ORG,
    listingId: '0190a000-0000-7000-8000-0000000000d1',
    serviceTitle: 'AC cleaning',
    quantity: 1,
    unitPrice: 150_000,
    startsAt,
    endsAt: new Date(startsAt.getTime() + 3_600_000),
    allDay: false,
    adminFee: { amount: 5_000, waived: true },
    address: { address: 'Jl. Melati 12, Bekasi', lat: -6.24, lng: 106.99 },
    now: new Date(startsAt.getTime() - 48 * 3_600_000),
  });
  bookings.rows.set(id, Booking.restore(b.snapshot()));
  return id;
};
const statusOf = (id: string) => bookings.rows.get(id)!.snapshot().status;
const B1 = '0190a000-0000-7000-8000-0000000000b1';
const B2 = '0190a000-0000-7000-8000-0000000000b2';

beforeEach(() => {
  bookings = new InMemoryBookings();
  slots = new FakeBookingSlots();
  uow = new FakeUnitOfWork();
  store = new BookingStore(bookings, waivedFee, new FakeReferenceCounter(), { namesOf: async () => new Map() }, uow);
  now = hoursBefore(1);
});

describe('ScheduleBookingTimersUseCase (on BookingCreated)', () => {
  it('adds the auto-cancel at 1 hour before the start and a reminder every 2 hours before it (each for that start)', async () => {
    const queue = new FakeBookingTimerQueue();
    await new ScheduleBookingTimersUseCase(queue).execute({ bookingId: B1, startsAt: start, submittedAt: hoursBefore(7) });
    expect(queue.list()).toEqual([
      { kind: 'reminder', bookingId: B1, at: hoursBefore(6), ref: start.toISOString() },
      { kind: 'reminder', bookingId: B1, at: hoursBefore(4), ref: start.toISOString() },
      { kind: 'reminder', bookingId: B1, at: hoursBefore(2), ref: start.toISOString() },
      { kind: 'auto-cancel', bookingId: B1, at: hoursBefore(1) },
    ]);
  });

  it('is safe to run twice for the same event', async () => {
    const queue = new FakeBookingTimerQueue();
    const use = new ScheduleBookingTimersUseCase(queue);
    await use.execute({ bookingId: B1, startsAt: start, submittedAt: hoursBefore(3) });
    await use.execute({ bookingId: B1, startsAt: start, submittedAt: hoursBefore(3) });
    expect(queue.list().map((j) => j.kind)).toEqual(['reminder', 'auto-cancel']);
  });
});

describe('AutoCancelBookingUseCase', () => {
  it('cancels a Pending booking that is due and releases its slot, in one unit of work', async () => {
    seed(B1);
    expect(await new AutoCancelBookingUseCase(store, bookings, slots, uow, clock).execute(B1)).toBe(true);
    expect(statusOf(B1)).toBe('cancelled');
    expect(slots.released).toEqual([{ bookingId: B1, reason: 'auto_cancelled' }]);
    expect(uow.runs).toBe(1);
    expect(bookings.announced.at(-1)).toMatchObject({ type: 'BookingStatusChanged', payload: { to: 'cancelled', cancellation: 'auto_cancelled' } });
  });

  it('does nothing early, for a confirmed booking, or for one that is gone', async () => {
    seed(B1);
    now = new Date(hoursBefore(1).getTime() - 1);
    const use = new AutoCancelBookingUseCase(store, bookings, slots, uow, clock);
    expect(await use.execute(B1)).toBe(false);
    now = hoursBefore(1);
    const b = bookings.rows.get(B1)!;
    b.confirm({ actor: { kind: 'member', userId: '0190a000-0000-7000-8000-000000000001', orgId: ORG, role: 'owner', assigned: false }, now: hoursBefore(5) });
    bookings.rows.set(B1, Booking.restore(b.snapshot()));
    expect(await use.execute(B1)).toBe(false);
    expect(await use.execute(B2)).toBe(false);
    expect(statusOf(B1)).toBe('booked');
    expect(slots.released).toEqual([]);
  });

  it('lets a lost race surface (BullMQ retries; the retry finds it no longer Pending)', async () => {
    seed(B1);
    bookings.stale = true;
    await expect(new AutoCancelBookingUseCase(store, bookings, slots, uow, clock).execute(B1)).rejects.toBeInstanceOf(ConflictError);
  });
});

describe('RemindPendingBookingUseCase', () => {
  it('announces a reminder while Pending, without changing the booking', async () => {
    seed(B1);
    now = hoursBefore(2);
    expect(await new RemindPendingBookingUseCase(store, bookings, clock).execute(B1)).toBe(true);
    expect(bookings.announced).toEqual([{ type: 'BookingPendingReminder', payload: expect.objectContaining({ bookingId: B1, orgId: ORG }) }]);
    expect(bookings.rows.get(B1)!.snapshot().version).toBe(0);
  });

  it('stays quiet once past the auto-cancel time or for a booking that is gone', async () => {
    seed(B1);
    const use = new RemindPendingBookingUseCase(store, bookings, clock);
    expect(await use.execute(B1)).toBe(false);
    expect(await use.execute(B2)).toBe(false);
    expect(bookings.announced).toEqual([]);
  });
});

describe('SweepPendingBookingsUseCase (safety net)', () => {
  it('auto-cancels every Pending booking past its time and counts them', async () => {
    seed(B1);
    seed(B2, { startsAt: new Date(start.getTime() + 24 * 3_600_000) });
    const autoCancel = new AutoCancelBookingUseCase(store, bookings, slots, uow, clock);
    expect(await new SweepPendingBookingsUseCase(bookings, autoCancel, clock).execute()).toBe(1);
    expect(statusOf(B1)).toBe('cancelled');
    expect(statusOf(B2)).toBe('pending');
  });

  it('keeps going when one booking loses a race', async () => {
    seed(B1);
    seed(B2, { startsAt: new Date(start.getTime() - 60_000) });
    const autoCancel = new AutoCancelBookingUseCase(store, bookings, slots, uow, clock);
    const flaky = { execute: async (id: string) => (id === B2 ? Promise.reject(new ConflictError('moved')) : autoCancel.execute(id)) } as AutoCancelBookingUseCase;
    expect(await new SweepPendingBookingsUseCase(bookings, flaky, clock).execute()).toBe(1);
    expect(statusOf(B1)).toBe('cancelled');
  });

  it('fails the run on any other error, so housekeeping logs it', async () => {
    seed(B1);
    const broken = { execute: async () => Promise.reject(new Error('database down')) } as unknown as AutoCancelBookingUseCase;
    await expect(new SweepPendingBookingsUseCase(bookings, broken, clock).execute()).rejects.toThrow('database down');
  });
});
