import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProviderMemberRole } from '@sernus/contracts';
import { FakeBookingOperators, FakeBookingTeam, FakeReferenceCounter, InMemoryBookings, waivedFee } from '../../../../test/fakes/booking.fakes.js';
import { FakeUnitOfWork } from '../../../../test/fakes/scheduling.fakes.js';
import { RuleViolationError } from '../../../shared/domain/errors.js';
import { Booking } from '../domain/booking.js';
import { BookingStore } from './booking-store.js';
import { JobMembers } from './job-members.js';
import { StartTripUseCase, type Trip } from './start-trip.use-case.js';

const ORG = '0190a000-0000-7000-8000-0000000000aa';
const B1 = '0190a000-0000-7000-8000-0000000000b1';
const CUSTOMER = '0190a000-0000-7000-8000-000000000c01';
const OP_USER = '0190a000-0000-7000-8000-000000000e01';
const OP_MEMBER = '0190a000-0000-7000-8000-000000000f01';
const OTHER_USER = '0190a000-0000-7000-8000-000000000e02';
const OTHER_MEMBER = '0190a000-0000-7000-8000-000000000f02';
const start = new Date('2026-12-20T03:00:00Z');
const hoursBefore = (h: number) => new Date(start.getTime() - h * 3_600_000);
const as = (userId: string, role: ProviderMemberRole = 'operator', orgId = ORG) => ({ userId, orgId, role });

let bookings: InMemoryBookings;
let team: FakeBookingTeam;
let operators: FakeBookingOperators;
let uow: FakeUnitOfWork;
let now: Date;
let useCase: StartTripUseCase;
let open: ReturnType<typeof vi.fn<(trip: Trip) => Promise<void>>>;

beforeEach(() => {
  bookings = new InMemoryBookings();
  team = new FakeBookingTeam();
  team.people = [
    { orgId: ORG, memberId: OP_MEMBER, userId: OP_USER, name: 'Rudi' },
    { orgId: ORG, memberId: OTHER_MEMBER, userId: OTHER_USER, name: 'Agus' },
  ];
  operators = new FakeBookingOperators();
  operators.operators.set(B1, OP_MEMBER);
  uow = new FakeUnitOfWork();
  now = hoursBefore(1);
  const store = new BookingStore(bookings, waivedFee, new FakeReferenceCounter(), { namesOf: async () => new Map() }, uow);
  useCase = new StartTripUseCase(store, new JobMembers(team, operators), uow, { now: () => now });
  open = vi.fn(async () => {});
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
  b.confirm({ actor: { kind: 'member', userId: 'x', orgId: ORG, role: 'owner', assigned: false }, now: hoursBefore(24) });
  const booked = Booking.restore({ ...b.snapshot(), version: 1 });
  bookings.rows.set(B1, booked);
});

const codeOf = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return e instanceof RuleViolationError ? e.code : (e as Error).constructor.name;
  }
  return 'no error';
};

describe('StartTripUseCase (Booked → On the way)', () => {
  it('the assigned operator starts the trip; the session opens in the same unit of work with where to go', async () => {
    expect(await useCase.execute(as(OP_USER), B1, { version: 1 }, open)).toEqual({ id: B1, status: 'on_the_way', version: 2, operatorMemberId: OP_MEMBER });
    expect(bookings.rows.get(B1)!.snapshot().status).toBe('on_the_way');
    expect(open).toHaveBeenCalledWith({ bookingId: B1, orgId: ORG, customerId: CUSTOMER, operatorMemberId: OP_MEMBER, operatorUserId: OP_USER, destination: { lat: -6.24, lng: 106.99 }, startsAt: start });
    expect(uow.runs).toBe(1);
    expect(bookings.announced.at(-1)).toMatchObject({ type: 'BookingStatusChanged', payload: { from: 'booked', to: 'on_the_way', actorId: OP_USER } });
  });

  it('another member of the team, even the Owner, cannot start someone else’s trip', async () => {
    for (const member of [as(OTHER_USER), as(OTHER_USER, 'owner')]) {
      expect(await codeOf(useCase.execute(member, B1, { version: 1 }, open))).toBe('ForbiddenError');
    }
    expect(open).not.toHaveBeenCalled();
  });

  it('nobody is assigned: refused, also for someone who is not in the team', async () => {
    operators.operators.clear();
    expect(await codeOf(useCase.execute(as(OP_USER), B1, { version: 1 }, open))).toBe('ForbiddenError');
    expect(await codeOf(useCase.execute(as('0190a000-0000-7000-8000-000000000e09'), B1, { version: 1 }, open))).toBe('ForbiddenError');
  });

  it('more than 2 hours before the start is too early', async () => {
    now = hoursBefore(3);
    expect(await codeOf(useCase.execute(as(OP_USER), B1, { version: 1 }, open))).toBe('TRIP_TOO_EARLY');
    expect(open).not.toHaveBeenCalled();
  });

  it('another business’s booking is not found; an old screen is a conflict', async () => {
    expect(await codeOf(useCase.execute(as(OP_USER, 'operator', '0190a000-0000-7000-8000-0000000000bb'), B1, { version: 1 }, open))).toBe('NotFoundError');
    expect(await codeOf(useCase.execute(as(OP_USER), B1, { version: 0 }, open))).toBe('ConflictError');
  });
});
