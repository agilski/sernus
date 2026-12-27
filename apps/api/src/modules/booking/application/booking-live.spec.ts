import { beforeEach, describe, expect, it } from 'vitest';
import type { ProviderMemberRole } from '@sernus/contracts';
import { FakeBookingOperators, FakeBookingTeam, InMemoryBookings } from '../../../../test/fakes/booking.fakes.js';
import { Booking } from '../domain/booking.js';
import { BookingLive } from './booking-live.js';

const ORG = '0190a000-0000-7000-8000-0000000000aa';
const OTHER_ORG = '0190a000-0000-7000-8000-0000000000ab';
const CUSTOMER = '0190a000-0000-7000-8000-000000000c01';
const OP_USER = '0190a000-0000-7000-8000-000000000d02';
const OP = '0190a000-0000-7000-8000-000000000e02';
const B1 = '0190a000-0000-7000-8000-0000000000b1';
const CHANGE = '0190b000-0000-7000-8000-000000000001';
const now = new Date('2026-12-14T03:00:00Z');

class FakeRealtime {
  sent: { rooms: readonly string[]; event: string; payload: unknown }[] = [];
  emit(rooms: readonly string[], event: string, payload: unknown) {
    this.sent.push({ rooms, event, payload });
  }
  disconnect() {}
}

let bookings: InMemoryBookings;
let team: FakeBookingTeam;
let operators: FakeBookingOperators;
let realtime: FakeRealtime;
let live: BookingLive;

const customer = (userId = CUSTOMER) => ({ user: { userId, kind: 'customer' as const, sessionId: '0190a000-0000-7000-8000-000000000501' }, member: null });
const staff = (role: ProviderMemberRole | null, orgId = ORG, userId = '0190a000-0000-7000-8000-000000000d01') => ({
  user: { userId, kind: 'staff' as const, sessionId: '0190a000-0000-7000-8000-000000000502' },
  member: role ? { userId, orgId, role } : null,
});

beforeEach(() => {
  bookings = new InMemoryBookings();
  bookings.rows.set(
    B1,
    Booking.create({
      id: B1,
      referenceNo: 'SRN-2612-0001',
      customerId: CUSTOMER,
      orgId: ORG,
      services: [{ listingId: '0190a000-0000-7000-8000-0000000000d1', title: 'AC cleaning', quantity: 1, unitPrice: 150_000, hours: 1 }],
      startsAt: new Date('2026-12-20T03:00:00Z'),
      endsAt: new Date('2026-12-20T04:00:00Z'),
      allDay: false,
      adminFee: { amount: 5_000, waived: true },
      address: { address: 'Jl. Melati 12, Bekasi', lat: -6.24, lng: 106.99 },
      now,
    }),
  );
  team = new FakeBookingTeam();
  team.people.push({ orgId: ORG, memberId: OP, userId: OP_USER, name: 'Budi' });
  operators = new FakeBookingOperators();
  realtime = new FakeRealtime();
  live = new BookingLive(bookings, team, operators, realtime);
});

describe("who may follow a booking's live updates", () => {
  it('its customer, and nobody else outside the business', async () => {
    expect(await live.canWatch(customer(), B1)).toBe(true);
    expect(await live.canWatch(customer('0190a000-0000-7000-8000-000000000c02'), B1)).toBe(false);
    expect(await live.canWatch(customer(), '0190a000-0000-7000-8000-0000000000b9')).toBe(false);
  });

  it("the business's Owner and Admins; not another business, nor staff outside a team", async () => {
    expect(await live.canWatch(staff('owner'), B1)).toBe(true);
    expect(await live.canWatch(staff('admin'), B1)).toBe(true);
    expect(await live.canWatch(staff('admin', OTHER_ORG), B1)).toBe(false);
    expect(await live.canWatch(staff(null), B1)).toBe(false);
  });

  it('an operator only while the job is theirs', async () => {
    const op = staff('operator', ORG, OP_USER);
    expect(await live.canWatch(op, B1)).toBe(false);
    operators.operators.set(B1, OP);
    expect(await live.canWatch(op, B1)).toBe(true);
    expect(await live.canWatch(staff('operator'), B1)).toBe(false);
  });
});

describe('status changes go out live', () => {
  it("to the booking's room, the business's room and the customer", () => {
    live.statusChanged({ changeId: CHANGE, bookingId: B1, orgId: ORG, customerId: CUSTOMER, from: 'pending', to: 'booked' }, now);
    expect(realtime.sent).toEqual([
      {
        rooms: [`booking:${B1}`, `org:${ORG}`, `user:${CUSTOMER}`],
        event: 'booking.status_changed',
        payload: { id: CHANGE, bookingId: B1, from: 'pending', to: 'booked', at: now.toISOString() },
      },
    ]);
  });

  it('an event saved before changes had ids is skipped (the apps catch up by reloading)', () => {
    live.statusChanged({ bookingId: B1, orgId: ORG, customerId: CUSTOMER, from: 'pending', to: 'booked' }, now);
    expect(realtime.sent).toEqual([]);
  });
});
