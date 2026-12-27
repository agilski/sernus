import { beforeEach, describe, expect, it } from 'vitest';
import { FakeBookingOperators, FakeBookingSlots, FakeBookingTimerQueue, FakeReferenceCounter, InMemoryBookings, waivedFee } from '../../../../test/fakes/booking.fakes.js';
import { FakeUnitOfWork } from '../../../../test/fakes/scheduling.fakes.js';
import { ConflictError } from '../../../shared/domain/errors.js';
import { Booking } from '../domain/booking.js';
import { BookingStore } from './booking-store.js';
import { PicTimersUseCase, RemindPicUseCase, AppointmentTimersUseCase, AutoCancelBookingUseCase, ClearBookingTimersUseCase, DepositTimersUseCase, ExpireDepositUseCase, ExpireQuoteUseCase, RemindDepositUseCase, SweepDepositsUseCase, QuoteBriefTimersUseCase, QuoteTimersUseCase, SweepExpiredQuotesUseCase, RemindAppointmentUseCase, RemindPendingBookingUseCase, ScheduleBookingTimersUseCase, SweepPendingBookingsUseCase } from './booking-timers.use-case.js';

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
    services: [{ listingId: '0190a000-0000-7000-8000-0000000000d1', title: 'AC cleaning', quantity: 1, unitPrice: 150_000, hours: 1 }],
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
    await new ScheduleBookingTimersUseCase(queue).execute({ bookingId: B1, type: 'standard', startsAt: start, submittedAt: hoursBefore(7) });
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
    await use.execute({ bookingId: B1, type: 'standard', startsAt: start, submittedAt: hoursBefore(3) });
    await use.execute({ bookingId: B1, type: 'standard', startsAt: start, submittedAt: hoursBefore(3) });
    expect(queue.list().map((j) => j.kind)).toEqual(['reminder', 'auto-cancel']);
  });
});

describe('quote request timers (12.1)', () => {
  it('a quote request gets one reminder 12 hours before its first date and the auto-cancel 6 hours before', async () => {
    const queue = new FakeBookingTimerQueue();
    await new ScheduleBookingTimersUseCase(queue).execute({ bookingId: B1, type: 'quote', startsAt: start, submittedAt: hoursBefore(72) });
    expect(queue.list()).toEqual([
      { kind: 'reminder', bookingId: B1, at: hoursBefore(12), ref: start.toISOString() },
      { kind: 'auto-cancel', bookingId: B1, at: hoursBefore(6) },
    ]);
  });

  it('no reminder for a request made 12 hours or less before', async () => {
    const queue = new FakeBookingTimerQueue();
    await new ScheduleBookingTimersUseCase(queue).execute({ bookingId: B1, type: 'quote', startsAt: start, submittedAt: hoursBefore(12) });
    expect(queue.list()).toEqual([{ kind: 'auto-cancel', bookingId: B1, at: hoursBefore(6) }]);
  });

  it('leaving Quote requested drops the auto-cancel; Pending too; other moves keep it', async () => {
    const queue = new FakeBookingTimerQueue();
    const clear = new ClearBookingTimersUseCase(queue);
    for (const id of [B1, B2]) await queue.add('auto-cancel', id, hoursBefore(6));
    await clear.execute({ bookingId: B1, from: 'quote_requested', to: 'cancelled' });
    expect(queue.list().map((j) => j.bookingId)).toEqual([B2]);
    await clear.execute({ bookingId: B2, from: 'booked', to: 'cancelled' });
    expect(queue.list().map((j) => j.bookingId)).toEqual([B2]);
  });

  it('new dates in an edited brief move the auto-cancel and add a reminder for the new start; same dates change nothing', async () => {
    const queue = new FakeBookingTimerQueue();
    const timers = new QuoteBriefTimersUseCase(queue);
    await queue.add('auto-cancel', B1, hoursBefore(6));
    const later = new Date(start.getTime() + 48 * 3_600_000);
    await timers.onEdited({ bookingId: B1, startsAt: start.toISOString(), datesChanged: false }, hoursBefore(30));
    expect(queue.list()).toEqual([{ kind: 'auto-cancel', bookingId: B1, at: hoursBefore(6) }]);
    await timers.onEdited({ bookingId: B1, startsAt: later.toISOString(), datesChanged: true }, hoursBefore(30));
    expect(queue.list()).toEqual([
      { kind: 'reminder', bookingId: B1, at: new Date(later.getTime() - 12 * 3_600_000), ref: later.toISOString() },
      { kind: 'auto-cancel', bookingId: B1, at: new Date(later.getTime() - 6 * 3_600_000) },
    ]);
  });
});

describe('quote expiry (12.2)', () => {
  const quoted = (id: string, expiresAt: Date) => {
    const b = Booking.requestQuote({
      id,
      referenceNo: 'SRN-2612-0002',
      customerId: `0190a000-0000-7000-8000-${id.slice(-12)}`,
      orgId: ORG,
      listingId: null,
      title: 'Warehouse cooling',
      startsAt: start,
      endsAt: new Date(start.getTime() + 24 * 3_600_000),
      address: { address: 'Jl. Melati 12, Bekasi', lat: -6.24, lng: 106.99 },
      brief: { custom: true, projectName: 'Warehouse cooling', startDate: '2026-12-20', days: 1, budget: null, questions: [], answers: {}, fileIds: [] },
      adminFee: { amount: 5_000, waived: true },
      now: hoursBefore(72),
    });
    b.sendQuote({
      actor: { kind: 'member', userId: '0190a000-0000-7000-8000-000000000002', orgId: ORG, role: 'admin', assigned: false },
      now: hoursBefore(48),
      quote: { lines: [{ description: 'Ducting', qty: 1, unitPrice: 1_000_000 }], schedule: [{ date: '2026-12-20', start: '10:00', end: '15:00' }], deposit: null, terms: { template: 'custom', body: 'No refunds.' }, expiresAt },
      time: { startsAt: start, endsAt: hoursBefore(-5) },
      latestExpiry: hoursBefore(10),
    });
    bookings.rows.set(id, Booking.restore(b.snapshot()));
  };

  it('a sent quote or revision gets an expiry job at its expiry, for that revision', async () => {
    const queue = new FakeBookingTimerQueue();
    await new QuoteTimersUseCase(queue).onSent({ bookingId: B1, revision: 2, expiresAt: hoursBefore(12).toISOString() });
    expect(queue.list()).toEqual([{ kind: 'quote-expiry', bookingId: B1, at: hoursBefore(12), ref: '2' }]);
  });

  it('the job expires the quote it was added for; a newer revision makes it do nothing', async () => {
    quoted(B1, hoursBefore(12));
    now = hoursBefore(12);
    const expire = new ExpireQuoteUseCase(store, bookings, clock);
    expect(await expire.execute(B1, '2')).toBe(false);
    expect(statusOf(B1)).toBe('quote_sent');
    expect(await expire.execute(B1, '1')).toBe(true);
    expect(statusOf(B1)).toBe('expired');
  });

  it('the sweep expires quotes whose job was lost', async () => {
    quoted(B1, hoursBefore(12));
    quoted(B2, hoursBefore(11));
    now = hoursBefore(12);
    expect(await new SweepExpiredQuotesUseCase(bookings, new ExpireQuoteUseCase(store, bookings, clock), clock).execute()).toBe(1);
    expect([statusOf(B1), statusOf(B2)]).toEqual(['expired', 'quote_sent']);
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

const confirm = (id: string) => {
  const b = bookings.rows.get(id)!;
  b.confirm({ actor: { kind: 'member', userId: '0190a000-0000-7000-8000-00000000ad01', orgId: ORG, role: 'owner', assigned: false }, now: hoursBefore(30) });
  b.pullEvents();
  b.pullHistory();
};
const changed = (id: string, from: 'pending' | 'booked', to: 'booked' | 'cancelled', type: 'standard' | 'quote' = 'standard') => ({ bookingId: id, from, to, type });

describe('AppointmentTimersUseCase (10.2)', () => {
  it('a confirmed standard booking gets its reminder job 2 hours before the start, for that start', async () => {
    seed(B1);
    const queue = new FakeBookingTimerQueue();
    now = hoursBefore(30);
    await new AppointmentTimersUseCase(queue, bookings, clock).onStatusChanged(changed(B1, 'pending', 'booked'));
    expect(queue.list()).toEqual([{ kind: 'appointment', bookingId: B1, at: hoursBefore(2), ref: start.toISOString() }]);
  });

  it('none for other moves, quotes, a booking gone, or one confirmed less than 2 hours before', async () => {
    seed(B1);
    const queue = new FakeBookingTimerQueue();
    const use = new AppointmentTimersUseCase(queue, bookings, clock);
    now = hoursBefore(30);
    await use.onStatusChanged(changed(B1, 'pending', 'cancelled'));
    await use.onStatusChanged(changed(B1, 'pending', 'booked', 'quote'));
    await use.onStatusChanged(changed(B2, 'pending', 'booked'));
    now = hoursBefore(1.5);
    await use.onStatusChanged(changed(B1, 'pending', 'booked'));
    expect(queue.list()).toEqual([]);
  });

  it('a Booked booking moved to a new time gets a reminder for the new start (the old job does nothing)', async () => {
    seed(B1);
    const queue = new FakeBookingTimerQueue();
    now = hoursBefore(30);
    const later = new Date(start.getTime() + 24 * 3_600_000);
    const use = new AppointmentTimersUseCase(queue, bookings, clock);
    await use.onRescheduled({ bookingId: B1, status: 'booked', to: { startsAt: later.toISOString() } });
    await use.onRescheduled({ bookingId: B1, status: 'pending', to: { startsAt: later.toISOString() } });
    expect(queue.list()).toEqual([{ kind: 'appointment', bookingId: B1, at: new Date(later.getTime() - 2 * 3_600_000), ref: later.toISOString() }]);
  });
});

describe('RemindAppointmentUseCase (10.2)', () => {
  it('announces the reminder for the start it was added for while Booked', async () => {
    seed(B1);
    confirm(B1);
    now = hoursBefore(2);
    expect(await new RemindAppointmentUseCase(store, bookings, clock).execute(B1, start.toISOString())).toBe(true);
    expect(bookings.announced).toEqual([{ type: 'AppointmentReminderDue', payload: expect.objectContaining({ bookingId: B1, orgId: ORG, startsAt: start.toISOString() }) }]);
  });

  it('stays quiet when the time changed, the booking is no longer Booked, or it is gone', async () => {
    seed(B1);
    seed(B2);
    confirm(B1);
    now = hoursBefore(2);
    const use = new RemindAppointmentUseCase(store, bookings, clock);
    expect(await use.execute(B1, hoursBefore(5).toISOString())).toBe(false);
    expect(await use.execute(B2, start.toISOString())).toBe(false);
    expect(await use.execute('0190a000-0000-7000-8000-0000000000b9', start.toISOString())).toBe(false);
    expect(bookings.announced).toEqual([]);
  });
});

describe('deposit timers (12.3)', () => {
  /** A quote with a 30% deposit, accepted 30 hours before the start: due 24 hours later (6 hours before). */
  const due = (id: string) => {
    const b = Booking.requestQuote({
      id,
      referenceNo: 'SRN-2612-0003',
      customerId: `0190a000-0000-7000-8000-${id.slice(-12)}`,
      orgId: ORG,
      listingId: null,
      title: 'Warehouse cooling',
      startsAt: start,
      endsAt: new Date(start.getTime() + 24 * 3_600_000),
      address: { address: 'Jl. Melati 12, Bekasi', lat: -6.24, lng: 106.99 },
      brief: { custom: true, projectName: 'Warehouse cooling', startDate: '2026-12-20', days: 1, budget: null, questions: [], answers: {}, fileIds: [] },
      adminFee: { amount: 5_000, waived: true },
      now: hoursBefore(72),
    });
    b.sendQuote({
      actor: { kind: 'member', userId: '0190a000-0000-7000-8000-000000000002', orgId: ORG, role: 'admin', assigned: false },
      now: hoursBefore(48),
      quote: { lines: [{ description: 'Ducting', qty: 1, unitPrice: 1_000_000 }], schedule: [{ date: '2026-12-20', start: '10:00', end: '15:00' }], deposit: { percent: 30 }, terms: { template: 'custom', body: 'No refunds.' }, expiresAt: hoursBefore(12) },
      time: { startsAt: start, endsAt: hoursBefore(-5) },
      latestExpiry: hoursBefore(10),
    });
    b.acceptQuote({ actor: { kind: 'customer', userId: b.snapshot().customerId }, now: hoursBefore(30), revision: 1, latestDeposit: hoursBefore(6) });
    bookings.rows.set(id, Booking.restore(b.snapshot()));
  };

  it('on DepositDue: the deadline job and the customer’s reminders 12 and 2 hours before it (those still ahead), each for that deadline', async () => {
    const queue = new FakeBookingTimerQueue();
    now = hoursBefore(30);
    await new DepositTimersUseCase(queue, clock).onDue({ bookingId: B1, dueBy: hoursBefore(6).toISOString() });
    const ref = hoursBefore(6).toISOString();
    expect(queue.list()).toEqual([
      { kind: 'deposit-reminder', bookingId: B1, at: hoursBefore(18), ref },
      { kind: 'deposit-reminder', bookingId: B1, at: hoursBefore(8), ref },
      { kind: 'deposit-expiry', bookingId: B1, at: hoursBefore(6), ref },
    ]);
  });

  it('the deadline job cancels a deposit still unpaid and frees its days; an older deadline’s job does nothing', async () => {
    due(B1);
    now = hoursBefore(6);
    const expire = new ExpireDepositUseCase(store, bookings, slots, uow, clock);
    expect(await expire.execute(B1, hoursBefore(7).toISOString())).toBe(false);
    expect(await expire.execute(B1, hoursBefore(6).toISOString())).toBe(true);
    expect(statusOf(B1)).toBe('cancelled');
    expect(slots.released).toEqual([{ bookingId: B1, reason: 'auto_cancelled' }]);
    expect(await expire.execute(B1, hoursBefore(6).toISOString())).toBe(false);
  });

  it('a reminder job raises DepositReminderDue only while it is still due by that deadline', async () => {
    due(B1);
    now = hoursBefore(18);
    const remind = new RemindDepositUseCase(store, bookings, clock);
    expect(await remind.execute(B1, hoursBefore(7).toISOString())).toBe(false);
    expect(await remind.execute(B1, hoursBefore(6).toISOString())).toBe(true);
    expect(bookings.announced.map((e) => e.type)).toEqual(['DepositReminderDue']);
  });

  it('the sweep cancels deposits whose job was lost', async () => {
    due(B1);
    due(B2);
    now = hoursBefore(6);
    const expire = new ExpireDepositUseCase(store, bookings, slots, uow, clock);
    expect(await new SweepDepositsUseCase(bookings, expire, clock).execute()).toBe(2);
    expect([statusOf(B1), statusOf(B2)]).toEqual(['cancelled', 'cancelled']);
  });
});

describe('The person in charge reminder (12.4)', () => {
  /** B1 as a quote job, Booked. */
  const bookedQuote = () => {
    seed(B1);
    bookings.rows.set(B1, Booking.restore({ ...bookings.rows.get(B1)!.snapshot(), type: 'quote', status: 'booked' }));
  };
  const quoteChange = (from: 'quote_sent' | 'deposit_due', to: 'booked' | 'cancelled') => ({ bookingId: B1, from, to, type: 'quote' as const });

  it('a quote job reaching Booked (accepted, or its deposit confirmed) gets reminders 24 and 2 hours before its first day, for that start', async () => {
    bookedQuote();
    const queue = new FakeBookingTimerQueue();
    now = hoursBefore(30);
    const use = new PicTimersUseCase(queue, bookings, clock);
    await use.onStatusChanged(quoteChange('deposit_due', 'booked'));
    expect(queue.list()).toEqual([
      { kind: 'pic-reminder', bookingId: B1, at: hoursBefore(24), ref: start.toISOString() },
      { kind: 'pic-reminder', bookingId: B1, at: hoursBefore(2), ref: start.toISOString() },
    ]);
  });

  it('none for a standard booking, another move, or a booking gone; only the 2-hour one inside 24 hours', async () => {
    bookedQuote();
    const queue = new FakeBookingTimerQueue();
    const use = new PicTimersUseCase(queue, bookings, clock);
    now = hoursBefore(30);
    await use.onStatusChanged(quoteChange('quote_sent', 'cancelled'));
    await use.onStatusChanged({ bookingId: B1, from: 'pending', to: 'booked', type: 'standard' });
    await use.onStatusChanged({ ...quoteChange('quote_sent', 'booked'), bookingId: B2 });
    expect(queue.list()).toEqual([]);
    now = hoursBefore(10);
    await use.onStatusChanged(quoteChange('quote_sent', 'booked'));
    expect(queue.list()).toEqual([{ kind: 'pic-reminder', bookingId: B1, at: hoursBefore(2), ref: start.toISOString() }]);
  });

  it('the job announces PicReminderDue only while nobody is in charge, for the start it was added for', async () => {
    bookedQuote();
    const operators = new FakeBookingOperators();
    const use = new RemindPicUseCase(store, bookings, operators, clock);
    now = hoursBefore(24);
    expect(await use.execute(B1, hoursBefore(5).toISOString())).toBe(false);
    expect(await use.execute(B2, start.toISOString())).toBe(false);
    expect(await use.execute(B1, start.toISOString())).toBe(true);
    expect(bookings.announced).toEqual([{ type: 'PicReminderDue', payload: { bookingId: B1, orgId: ORG, startsAt: start.toISOString() } }]);
    operators.operators.set(B1, '0190a000-0000-7000-8000-0000000000e1');
    expect(await use.execute(B1, start.toISOString())).toBe(false);
    expect(bookings.announced).toHaveLength(1);
  });
});
