import { beforeEach, describe, expect, it } from 'vitest';
import type { ProviderMemberRole } from '@sernus/contracts';
import { FakeBookingCustomers, FakeBookingProviders, FakeBookingSlots, FakeBookingTimerQueue, FakeReferenceCounter, InMemoryBookings, waivedFee } from '../../../../test/fakes/booking.fakes.js';
import { FakeUnitOfWork } from '../../../../test/fakes/scheduling.fakes.js';
import { ConflictError, ForbiddenError, NotFoundError, RuleViolationError } from '../../../shared/domain/errors.js';
import { Booking } from '../domain/booking.js';
import { ConfirmBookingUseCase, DeclineBookingUseCase } from './answer-booking.use-case.js';
import { ClearBookingTimersUseCase } from './booking-timers.use-case.js';
import { BookingStore } from './booking-store.js';

const ORG = '0190a000-0000-7000-8000-0000000000aa';
const OTHER_ORG = '0190a000-0000-7000-8000-0000000000bb';
const B1 = '0190a000-0000-7000-8000-0000000000b1';
const start = new Date('2026-12-20T03:00:00Z');
const hoursBefore = (h: number) => new Date(start.getTime() - h * 3_600_000);
const member = (role: ProviderMemberRole, orgId = ORG) => ({ userId: `0190a000-0000-7000-8000-00000000000${role.length}`, orgId, role });

let bookings: InMemoryBookings;
let slots: FakeBookingSlots;
let uow: FakeUnitOfWork;
let names: Map<string, string | null>;
let now: Date;
let confirm: ConfirmBookingUseCase;
let providers: FakeBookingProviders;
let decline: DeclineBookingUseCase;

let customers: FakeBookingCustomers;

beforeEach(() => {
  bookings = new InMemoryBookings();
  slots = new FakeBookingSlots();
  uow = new FakeUnitOfWork();
  names = new Map();
  now = hoursBefore(24);
  const store = new BookingStore(bookings, waivedFee, new FakeReferenceCounter(), { namesOf: async () => names }, uow);
  const clock = { now: () => now };
  providers = new FakeBookingProviders();
  customers = new FakeBookingCustomers();
  confirm = new ConfirmBookingUseCase(store, providers, uow, clock, customers);
  decline = new DeclineBookingUseCase(store, slots, uow, clock);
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
    now: hoursBefore(48),
  });
  bookings.rows.set(B1, Booking.restore(b.snapshot()));
});

const row = () => bookings.rows.get(B1)!.snapshot();
const codeOf = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    if (e instanceof RuleViolationError) return e.code;
    return (e as Error).constructor.name;
  }
  return 'no error';
};

describe('ConfirmBookingUseCase (Pending → Booked)', () => {
  it('the Owner or an Admin confirms; the answer has the new version', async () => {
    expect(await confirm.execute(member('admin'), B1, { version: 0 })).toEqual({ id: B1, status: 'booked', version: 1 });
    expect(row()).toMatchObject({ status: 'booked', version: 1 });
    expect(bookings.announced.at(-1)).toMatchObject({ type: 'BookingStatusChanged', payload: { from: 'pending', to: 'booked', actorKind: 'member', actorRole: 'admin' } });
  });

  it('an Operator may not; another business’s booking is not found (no hint it exists)', async () => {
    await expect(confirm.execute(member('operator'), B1, { version: 0 })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(confirm.execute(member('owner', OTHER_ORG), B1, { version: 0 })).rejects.toBeInstanceOf(NotFoundError);
    await expect(confirm.execute(member('owner'), '0190a000-0000-7000-8000-0000000000b9', { version: 0 })).rejects.toBeInstanceOf(NotFoundError);
    expect(row().status).toBe('pending');
  });

  it('a screen showing an older version gets 409 naming who changed it', async () => {
    await confirm.execute(member('admin'), B1, { version: 0 });
    names.set(member('admin').userId, 'Rina');
    bookings.last = { actorKind: 'member', actorId: member('admin').userId, actorRole: 'admin', at: now };
    const error = await confirm.execute(member('owner'), B1, { version: 0 }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ConflictError);
    expect((error as ConflictError).details).toEqual({ changedBy: { name: 'Rina' } });
  });

  it('a lost race at save is a 409 too', async () => {
    bookings.stale = true;
    await expect(confirm.execute(member('owner'), B1, { version: 0 })).rejects.toBeInstanceOf(ConflictError);
  });

  it('refused from 1 hour before the start', async () => {
    now = hoursBefore(1);
    expect(await codeOf(confirm.execute(member('owner'), B1, { version: 0 }))).toBe('CONFIRM_TOO_LATE');
  });
});

describe('Confirming with an operator (6.4: dispatch pins the operator in the same unit of work)', () => {
  it('runs the pin step after the save, inside the same unit of work (booking row first, then the slot lock)', async () => {
    const seen: string[] = [];
    await confirm.execute(member('owner'), B1, { version: 0 }, async () => {
      seen.push(`${row().status}@${uow.runs}`);
    });
    expect(seen).toEqual(['booked@1']);
  });

  it('a refused pin fails the unit of work (it rolls back); refused booking rules never reach the pin', async () => {
    const refusal = new RuleViolationError('MEMBER_UNAVAILABLE', 'Busy then');
    await expect(confirm.execute(member('owner'), B1, { version: 0 }, () => Promise.reject(refusal))).rejects.toBe(refusal);
    let pinned = false;
    bookings.rows.set(B1, Booking.restore({ ...row(), status: 'pending', version: 0 }));
    now = hoursBefore(1);
    await expect(
      confirm.execute(member('owner'), B1, { version: 0 }, async () => {
        pinned = true;
      }),
    ).rejects.toBeInstanceOf(RuleViolationError);
    expect(pinned).toBe(false);
  });
});

describe('DeclineBookingUseCase (Pending → Cancelled)', () => {
  it('declines with the reason and releases the slot in one unit of work', async () => {
    expect(await decline.execute(member('owner'), B1, { version: 0, reason: 'Fully booked that day' })).toEqual({ id: B1, status: 'cancelled', version: 1, operatorMemberId: null });
    expect(row().status).toBe('cancelled');
    expect(slots.released).toEqual([{ bookingId: B1, reason: 'declined' }]);
    expect(uow.runs).toBe(1);
    expect(bookings.announced.at(-1)).toMatchObject({ payload: { to: 'cancelled', cancellation: 'declined' } });
    expect(JSON.stringify(bookings.announced)).not.toContain('Fully booked');
  });

  it('nothing changes when refused: an Operator, another business, a confirmed booking, an old version', async () => {
    await expect(decline.execute(member('operator'), B1, { version: 0, reason: 'No' })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(decline.execute(member('admin', OTHER_ORG), B1, { version: 0, reason: 'No' })).rejects.toBeInstanceOf(NotFoundError);
    await expect(decline.execute(member('admin'), B1, { version: 3, reason: 'No' })).rejects.toBeInstanceOf(ConflictError);
    await confirm.execute(member('admin'), B1, { version: 0 });
    expect(await codeOf(decline.execute(member('admin'), B1, { version: 1, reason: 'No' }))).toBe('INVALID_TRANSITION');
    expect(slots.released).toEqual([]);
  });
});

describe('ClearBookingTimersUseCase (on leaving Pending)', () => {
  it('removes the auto-cancel job once a booking leaves Pending; other changes leave timers alone', async () => {
    const queue = new FakeBookingTimerQueue();
    await queue.add('auto-cancel', B1, hoursBefore(1));
    const clear = new ClearBookingTimersUseCase(queue);
    await clear.execute({ bookingId: B1, from: 'booked', to: 'on_the_way' });
    expect(queue.list()).toHaveLength(1);
    await clear.execute({ bookingId: B1, from: 'pending', to: 'booked' });
    await clear.execute({ bookingId: B1, from: 'pending', to: 'booked' }); // at least once
    expect(queue.list()).toEqual([]);
  });
});

describe('A suspended business (13.3)', () => {
  it('can’t confirm a Pending booking (it is being cancelled); it can still decline', async () => {
    providers.suspended.add(ORG);
    expect(await codeOf(confirm.execute(member('admin'), B1, { version: 0 }))).toBe('PROVIDER_SUSPENDED');
    expect(row().status).toBe('pending');
  });
});

describe('A banned customer (13.3)', () => {
  it('their Pending booking can’t be confirmed (it is being cancelled)', async () => {
    customers.banned.add(row().customerId);
    await expect(confirm.execute(member('admin'), B1, { version: 0 })).rejects.toMatchObject({ code: 'CUSTOMER_BANNED' });
    expect(row().status).toBe('pending');
  });
});
