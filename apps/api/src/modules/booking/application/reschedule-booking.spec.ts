import { beforeEach, describe, expect, it } from 'vitest';
import type { ProviderMemberRole } from '@sernus/contracts';
import { FakeBookingSlots, FakeBookingTimerQueue, FakeReferenceCounter, InMemoryBookings, waivedFee } from '../../../../test/fakes/booking.fakes.js';
import { FakeUnitOfWork } from '../../../../test/fakes/scheduling.fakes.js';
import { ConflictError, RuleViolationError } from '../../../shared/domain/errors.js';
import { Booking, type BookingTime } from '../domain/booking.js';
import { BookingStore } from './booking-store.js';
import {
  AcceptRescheduleUseCase,
  DeclineRescheduleUseCase,
  ExpireRescheduleUseCase,
  RescheduleBookingUseCase,
  RescheduleTimersUseCase,
  SweepReschedulesUseCase,
  WithdrawRescheduleUseCase,
} from './reschedule-booking.use-case.js';
import { RemindPendingBookingUseCase } from './booking-timers.use-case.js';

const ORG = '0190a000-0000-7000-8000-0000000000aa';
const B1 = '0190a000-0000-7000-8000-0000000000b1';
const CUSTOMER = '0190a000-0000-7000-8000-000000000c01';
const start = new Date('2026-12-20T03:00:00Z'); // 10:00 WIB
const HOUR = 3_600_000;
const hoursBefore = (h: number) => new Date(start.getTime() - h * HOUR);
const plus = (h: number) => new Date(start.getTime() + h * HOUR);
const member = (role: ProviderMemberRole, orgId = ORG) => ({ userId: `0190a000-0000-7000-8000-00000000000${role.length}`, orgId, role });
const customer = (userId = CUSTOMER) => ({ userId, kind: 'customer' as const, sessionId: '0190a000-0000-7000-8000-000000000501' });

let bookings: InMemoryBookings;
let slots: FakeBookingSlots;
let uow: FakeUnitOfWork;
let queue: FakeBookingTimerQueue;
let now: Date;
let reschedule: RescheduleBookingUseCase;
let withdraw: WithdrawRescheduleUseCase;
let decline: DeclineRescheduleUseCase;
let accept: AcceptRescheduleUseCase;
let expire: ExpireRescheduleUseCase;
let sweep: SweepReschedulesUseCase;
let timers: RescheduleTimersUseCase;
let remind: RemindPendingBookingUseCase;

const put = (status: 'pending' | 'booked' | 'on_the_way', o: { allDay?: boolean } = {}) => {
  const b = Booking.create({
    id: B1,
    referenceNo: 'SRN-2612-0001',
    customerId: CUSTOMER,
    orgId: ORG,
    services: [{ listingId: '0190a000-0000-7000-8000-0000000000d1', title: 'AC cleaning', quantity: 2, unitPrice: 150_000, hours: 1 }],
    startsAt: o.allDay ? new Date('2026-12-20T01:00:00Z') : start,
    endsAt: o.allDay ? new Date('2026-12-20T10:00:00Z') : plus(2),
    allDay: o.allDay ?? false,
    adminFee: { amount: 5_000, waived: true },
    address: { address: 'Jl. Melati 12, Bekasi', lat: -6.24, lng: 106.99 },
    now: hoursBefore(48),
  });
  bookings.rows.set(B1, Booking.restore({ ...b.snapshot(), status, version: status === 'pending' ? 0 : 1 }));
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
const ask = async (startAt = plus(4)) => reschedule.execute(customer(), B1, { version: row().version, start: startAt.toISOString() });

beforeEach(() => {
  bookings = new InMemoryBookings();
  slots = new FakeBookingSlots();
  uow = new FakeUnitOfWork();
  queue = new FakeBookingTimerQueue();
  now = hoursBefore(24);
  const clock = { now: () => now };
  const store = new BookingStore(bookings, waivedFee, new FakeReferenceCounter(), { namesOf: async () => new Map() }, uow);
  reschedule = new RescheduleBookingUseCase(store, slots, uow, clock);
  withdraw = new WithdrawRescheduleUseCase(store, clock);
  decline = new DeclineRescheduleUseCase(store, clock);
  accept = new AcceptRescheduleUseCase(store, uow, clock);
  expire = new ExpireRescheduleUseCase(store, bookings, clock);
  sweep = new SweepReschedulesUseCase(bookings, expire, clock);
  timers = new RescheduleTimersUseCase(queue);
  remind = new RemindPendingBookingUseCase(store, bookings, clock);
});

describe('RC-01: a Pending booking’s time simply changes', () => {
  it('moves the booking and its hold together, keeping its length', async () => {
    put('pending');
    const result = await ask(plus(4));
    expect(result).toEqual({ id: B1, status: 'pending', version: 1, startsAt: plus(4).toISOString(), endsAt: plus(6).toISOString(), allDay: false, reschedule: null });
    expect(row()).toMatchObject({ startsAt: plus(4), endsAt: plus(6), version: 1 });
    expect(slots.moved).toEqual([{ bookingId: B1, time: { start: plus(4), hours: 2 } }]);
    expect(uow.runs).toBeGreaterThan(0);
    expect(bookings.announced.map((e) => e.type)).toEqual(['BookingRescheduled']);
  });

  it('a full-day booking moves to another date, from that day’s opening to its closing', async () => {
    put('pending', { allDay: true });
    slots.opening = { opens: new Date('2026-12-21T01:00:00Z'), closes: new Date('2026-12-21T10:00:00Z') };
    const result = await reschedule.execute(customer(), B1, { version: 0, date: '2026-12-21' });
    expect(result).toMatchObject({ startsAt: '2026-12-21T01:00:00.000Z', endsAt: '2026-12-21T10:00:00.000Z', allDay: true });
    expect(slots.moved).toEqual([{ bookingId: B1, time: { date: '2026-12-21', allDay: true } }]);
  });

  it('refuses the wrong kind of time, a closed day, and a time taken or not offered; nothing changes', async () => {
    put('pending', { allDay: true });
    expect(await codeOf(reschedule.execute(customer(), B1, { version: 0, start: plus(4).toISOString() }))).toBe('SLOT_NOT_OFFERED');
    expect(await codeOf(reschedule.execute(customer(), B1, { version: 0, date: '2026-12-21' }))).toBe('SLOT_NOT_OFFERED');
    put('pending');
    expect(await codeOf(reschedule.execute(customer(), B1, { version: 0, date: '2026-12-21' }))).toBe('SLOT_NOT_OFFERED');
    slots.moveVerdict = 'taken';
    expect(await codeOf(ask())).toBe('SLOT_TAKEN');
    put('pending'); // the fake keeps the save; the real unit of work rolls it back (e2e)
    slots.moveVerdict = 'not_offered';
    expect(await codeOf(ask())).toBe('SLOT_NOT_OFFERED');
    expect(slots.moved).toEqual([]);
  });

  it('only the customer’s own booking, at the version their screen showed', async () => {
    put('pending');
    expect(await codeOf(reschedule.execute(customer('0190a000-0000-7000-8000-000000000c02'), B1, { version: 0, start: plus(4).toISOString() }))).toBe('NotFoundError');
    expect(await codeOf(reschedule.execute(customer(), B1, { version: 3, start: plus(4).toISOString() }))).toBe('ConflictError');
  });

  it('moves the auto-cancel job and the reminders to the new time; the old reminders do nothing', async () => {
    put('pending');
    await ask(plus(4));
    await timers.onRescheduled({ bookingId: B1, status: 'pending', to: { startsAt: plus(4).toISOString() } }, hoursBefore(24));
    const jobs = queue.list();
    expect(jobs.filter((j) => j.kind === 'auto-cancel').map((j) => j.at)).toEqual([plus(3)]);
    expect(jobs.filter((j) => j.kind === 'reminder').every((j) => j.ref === plus(4).toISOString())).toBe(true);
    expect(jobs.filter((j) => j.kind === 'reminder').at(-1)!.at).toEqual(plus(2));
    await timers.onRescheduled({ bookingId: B1, status: 'booked', to: { startsAt: plus(6).toISOString() } }, hoursBefore(24));
    expect(queue.list()).toEqual(jobs);

    now = hoursBefore(4);
    expect(await remind.execute(B1, start.toISOString())).toBe(false);
    expect(await remind.execute(B1, row().startsAt.toISOString())).toBe(true);
    expect(await remind.execute(B1)).toBe(true);
  });
});

describe('RC-02: a Booked booking’s request', () => {
  it('waits for the provider; the booking keeps its time; checked free, not held', async () => {
    put('booked');
    const result = await ask();
    expect(result).toMatchObject({ status: 'booked', version: 2, startsAt: start.toISOString(), reschedule: { status: 'pending', startsAt: plus(4).toISOString(), endsAt: plus(6).toISOString(), answerBy: hoursBefore(1).toISOString(), decidedAt: null, reason: null } });
    expect(row()).toMatchObject({ startsAt: start, reschedule: { status: 'pending' } });
    expect(slots.checked).toEqual([{ bookingId: B1, time: { start: plus(4), hours: 2 } }]);
    expect(slots.moved).toEqual([]);
    expect([...bookings.requests.values()]).toMatchObject([{ bookingId: B1, status: 'pending' }]);
  });

  it('refuses a time nobody is free or not offered, a second request, and from 2 hours before', async () => {
    put('booked');
    slots.checkVerdict = 'taken';
    expect(await codeOf(ask())).toBe('SLOT_TAKEN');
    slots.checkVerdict = 'not_offered';
    expect(await codeOf(ask())).toBe('SLOT_NOT_OFFERED');
    slots.checkVerdict = 'free';
    await ask();
    expect(await codeOf(ask(plus(6)))).toBe('RESCHEDULE_PENDING');
    put('booked');
    now = hoursBefore(2);
    slots.checkVerdict = 'taken';
    expect(await codeOf(ask())).toBe('BOOKING_LOCKED');
    put('on_the_way');
    expect(await codeOf(ask())).toBe('INVALID_TRANSITION');
  });

  it('the customer withdraws it, then asks again', async () => {
    put('booked');
    await ask();
    const result = await withdraw.execute(customer(), B1, { version: 2 });
    expect(result).toMatchObject({ version: 3, reschedule: { status: 'withdrawn' } });
    expect(row().reschedule).toBeNull();
    expect(await codeOf(withdraw.execute(customer(), B1, { version: 3 }))).toBe('NO_RESCHEDULE_REQUEST');
    expect((await ask(plus(6))).reschedule).toMatchObject({ status: 'pending', startsAt: plus(6).toISOString() });
  });

  it('the Owner or an Admin declines with a reason; the time stays', async () => {
    put('booked');
    await ask();
    expect(await codeOf(decline.execute(member('operator'), B1, { version: 2, reason: 'No' }))).toBe('ForbiddenError');
    expect(await codeOf(decline.execute(member('admin', '0190a000-0000-7000-8000-0000000000bb'), B1, { version: 2, reason: 'No' }))).toBe('NotFoundError');
    const result = await decline.execute(member('admin'), B1, { version: 2, reason: 'Fully booked' });
    expect(result).toMatchObject({ version: 3, startsAt: start.toISOString(), reschedule: { status: 'declined', reason: 'Fully booked' } });
  });

  it('accepting moves the booking, then runs the pin (dispatch moves the hold to an operator free then)', async () => {
    put('booked');
    await ask();
    const pinned: { orgId: string; time: BookingTime; savedFirst: boolean }[] = [];
    const result = await accept.execute(member('owner'), B1, { version: 2 }, async (orgId, time) => {
      pinned.push({ orgId, time, savedFirst: row().version === 3 });
    });
    expect(result).toMatchObject({ status: 'booked', version: 3, startsAt: plus(4).toISOString(), endsAt: plus(6).toISOString(), reschedule: { status: 'accepted' } });
    expect(pinned).toEqual([{ orgId: ORG, time: { startsAt: plus(4), endsAt: plus(6), allDay: false }, savedFirst: true }]);
  });

  it('a refused pin fails the accept (the unit of work rolls it back, e2e); past the answer time it has expired', async () => {
    put('booked');
    await ask();
    expect(
      await codeOf(
        accept.execute(member('owner'), B1, { version: 2 }, async () => {
          throw new RuleViolationError('MEMBER_UNAVAILABLE', 'busy');
        }),
      ),
    ).toBe('MEMBER_UNAVAILABLE');
    put('booked');
    await ask();
    now = hoursBefore(1);
    expect(await codeOf(accept.execute(member('owner'), B1, { version: row().version }))).toBe('RESCHEDULE_EXPIRED');
  });
});

describe('RC-05: expiry at 1 hour before the current start', () => {
  it('the request’s job is added when asked, at its answer time', async () => {
    await timers.onRequested({ bookingId: B1, requestId: 'r1', answerBy: hoursBefore(1).toISOString() });
    expect(queue.list()).toEqual([{ kind: 'reschedule-expiry', bookingId: B1, at: hoursBefore(1), ref: 'r1' }]);
  });

  it('the job expires a request still waiting; the time stays; else it does nothing', async () => {
    put('booked');
    await ask();
    const requestId = row().reschedule!.id;
    now = hoursBefore(1.5);
    expect(await expire.execute(B1, requestId)).toBe(false);
    now = hoursBefore(1);
    expect(await expire.execute(B1, 'another')).toBe(false);
    expect(await expire.execute(B1, requestId)).toBe(true);
    expect(row()).toMatchObject({ startsAt: start, reschedule: null });
    expect(bookings.requests.get(requestId)).toMatchObject({ status: 'expired' });
    expect(await expire.execute(B1, requestId)).toBe(false);
    expect(await expire.execute('nope', requestId)).toBe(false);
  });

  it('the sweep expires requests whose job was lost; one that lost a race waits for the next run', async () => {
    put('booked');
    await ask();
    now = hoursBefore(0.5);
    bookings.stale = true;
    expect(await sweep.execute()).toBe(0);
    bookings.stale = false;
    expect(await sweep.execute()).toBe(1);
    expect(await sweep.execute()).toBe(0);
  });

  it('a lost race in the expiry job throws (the job retries and then finds nothing to do)', async () => {
    put('booked');
    await ask();
    now = hoursBefore(1);
    bookings.stale = true;
    await expect(expire.execute(B1, row().reschedule!.id)).rejects.toBeInstanceOf(ConflictError);
  });
});
