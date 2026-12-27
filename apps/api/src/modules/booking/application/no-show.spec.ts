import { beforeEach, describe, expect, it } from 'vitest';
import type { BookingStatus, ProviderMemberRole } from '@sernus/contracts';
import { FakeBookingOperators, FakeBookingPhotos, FakeBookingSlots, FakeBookingTeam, FakeReferenceCounter, InMemoryBookings, waivedFee } from '../../../../test/fakes/booking.fakes.js';
import { FakeUnitOfWork } from '../../../../test/fakes/scheduling.fakes.js';
import { ConflictError, NotFoundError, RuleViolationError } from '../../../shared/domain/errors.js';
import { Booking } from '../domain/booking.js';
import { BookingStore } from './booking-store.js';
import { JobMembers } from './job-members.js';
import { CustomerNotThereUseCase, TechnicianDidntComeUseCase } from './no-show.use-case.js';

const ORG = '0190a000-0000-7000-8000-0000000000aa';
const B1 = '0190a000-0000-7000-8000-0000000000b1';
const CUSTOMER = '0190a000-0000-7000-8000-000000000c01';
const OP_USER = '0190a000-0000-7000-8000-000000000e01';
const OP_MEMBER = '0190a000-0000-7000-8000-000000000f01';
const PHOTO = '0190a000-0000-7000-8000-000000000a01';
const start = new Date('2026-12-20T03:00:00Z');
const minutes = (m: number) => new Date(start.getTime() + m * 60_000);
const operator = (role: ProviderMemberRole = 'operator', orgId = ORG) => ({ userId: OP_USER, orgId, role });
const customer = (userId = CUSTOMER) => ({ userId, kind: 'customer' as const, sessionId: '0190a000-0000-7000-8000-000000000501' });

let bookings: InMemoryBookings;
let slots: FakeBookingSlots;
let photos: FakeBookingPhotos;
let uow: FakeUnitOfWork;
let now: Date;
let notThere: CustomerNotThereUseCase;
let didntCome: TechnicianDidntComeUseCase;

const put = (status: BookingStatus, version: number) => {
  const b = Booking.create({
    id: B1,
    referenceNo: 'SRN-2612-0001',
    customerId: CUSTOMER,
    orgId: ORG,
    services: [{ listingId: '0190a000-0000-7000-8000-0000000000d1', title: 'AC cleaning', quantity: 1, unitPrice: 150_000, hours: 1 }],
    startsAt: start,
    endsAt: minutes(60),
    allDay: false,
    adminFee: { amount: 5_000, waived: true },
    address: { address: 'Jl. Melati 12, Bekasi', lat: -6.24, lng: 106.99 },
    now: minutes(-48 * 60),
  });
  bookings.rows.set(B1, Booking.restore({ ...b.snapshot(), status, version }));
};
const codeOf = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return e instanceof RuleViolationError ? e.code : (e as Error).constructor.name;
  }
  return 'no error';
};

beforeEach(() => {
  bookings = new InMemoryBookings();
  slots = new FakeBookingSlots();
  photos = new FakeBookingPhotos();
  photos.valid.add(PHOTO);
  photos.uploadedAt.set(PHOTO, minutes(35));
  uow = new FakeUnitOfWork();
  const team = new FakeBookingTeam();
  team.people = [{ orgId: ORG, memberId: OP_MEMBER, userId: OP_USER, name: 'Rudi' }];
  const operators = new FakeBookingOperators();
  operators.operators.set(B1, OP_MEMBER);
  const store = new BookingStore(bookings, waivedFee, new FakeReferenceCounter(), { namesOf: async () => new Map() }, uow);
  const clock = { now: () => now };
  notThere = new CustomerNotThereUseCase(store, new JobMembers(team, operators), slots, photos, uow, clock);
  didntCome = new TechnicianDidntComeUseCase(store, slots, uow, clock);
});

describe('Customer not there (8.3)', () => {
  beforeEach(() => {
    put('on_the_way', 2);
    now = minutes(40);
  });

  it('cancels with the photo attached and the slot released, in one unit of work', async () => {
    expect(await notThere.execute(operator(), B1, { version: 2, mediaId: PHOTO }, minutes(5))).toEqual({ id: B1, status: 'cancelled', version: 3, operatorMemberId: null });
    expect(bookings.rows.get(B1)!.snapshot().status).toBe('cancelled');
    expect(photos.attached).toEqual([{ mediaId: PHOTO, by: OP_USER, bookingId: B1, uploadedFrom: minutes(5) }]);
    expect(bookings.history.get(B1)?.at(-1)).toMatchObject({ to: 'cancelled', reasonCode: 'customer_not_there', mediaId: PHOTO });
    expect(slots.released).toEqual([{ bookingId: B1, reason: 'cancelled' }]);
    expect(uow.runs).toBeGreaterThan(0);
  });

  it('a photo whose upload began before arriving is INVALID_PHOTO (an old photo can\'t be reused)', async () => {
    photos.uploadedAt.set(PHOTO, minutes(4));
    expect(await codeOf(notThere.execute(operator(), B1, { version: 2, mediaId: PHOTO }, minutes(5)))).toBe('INVALID_PHOTO');
    expect(slots.released).toEqual([]);
  });

  it('a photo that is not theirs or not uploaded is INVALID_PHOTO, and nothing changes', async () => {
    expect(await codeOf(notThere.execute(operator(), B1, { version: 2, mediaId: '0190a000-0000-7000-8000-000000000a99' }, minutes(5)))).toBe('INVALID_PHOTO');
    expect(slots.released).toEqual([]);
  });

  it('too early, not arrived, a stale version or another business is refused', async () => {
    expect(await codeOf(notThere.execute(operator(), B1, { version: 2, mediaId: PHOTO }, minutes(15)))).toBe('NO_SHOW_TOO_EARLY');
    expect(await codeOf(notThere.execute(operator(), B1, { version: 2, mediaId: PHOTO }, null))).toBe('NOT_ARRIVED');
    expect(await codeOf(notThere.execute(operator(), B1, { version: 1, mediaId: PHOTO }, minutes(5)))).toBe(ConflictError.name);
    expect(await codeOf(notThere.execute(operator('operator', '0190a000-0000-7000-8000-0000000000bb'), B1, { version: 2, mediaId: PHOTO }, minutes(5)))).toBe(NotFoundError.name);
    expect(photos.attached).toEqual([]);
  });
});

describe("Technician didn't come (8.3)", () => {
  beforeEach(() => {
    put('booked', 1);
    now = minutes(60);
  });

  it('the customer cancels and the slot is released', async () => {
    expect(await didntCome.execute(customer(), B1, { version: 1 })).toEqual({ id: B1, status: 'cancelled', version: 2, operatorMemberId: null });
    expect(slots.released).toEqual([{ bookingId: B1, reason: 'cancelled' }]);
  });

  it('too early, someone else\'s booking or a stale version is refused', async () => {
    now = minutes(59);
    expect(await codeOf(didntCome.execute(customer(), B1, { version: 1 }))).toBe('NO_SHOW_TOO_EARLY');
    now = minutes(60);
    expect(await codeOf(didntCome.execute(customer('0190a000-0000-7000-8000-000000000c02'), B1, { version: 1 }))).toBe(NotFoundError.name);
    expect(await codeOf(didntCome.execute(customer(), B1, { version: 0 }))).toBe(ConflictError.name);
    expect(slots.released).toEqual([]);
  });
});
