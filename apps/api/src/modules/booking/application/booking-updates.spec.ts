import { beforeEach, describe, expect, it } from 'vitest';
import type { BookingStatus, ProviderMemberRole } from '@sernus/contracts';
import { FakeBookingOperators, FakeBookingTeam, InMemoryBookings } from '../../../../test/fakes/booking.fakes.js';
import { RuleViolationError } from '../../../shared/domain/errors.js';
import { Booking } from '../domain/booking.js';
import { BookingUpdates, UPDATES_LOOKBACK_MS } from './booking-updates.js';

const ORG = '0190a000-0000-7000-8000-0000000000aa';
const OTHER_ORG = '0190a000-0000-7000-8000-0000000000ab';
const CUSTOMER = '0190a000-0000-7000-8000-000000000c01';
const OTHER_CUSTOMER = '0190a000-0000-7000-8000-000000000c02';
const OP_USER = '0190a000-0000-7000-8000-000000000d02';
const OP = '0190a000-0000-7000-8000-000000000e02';
const now = new Date('2026-12-20T01:00:00Z');
const id = (n: number) => `0190a000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const change = (n: number) => `0190b000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const sec = (s: number) => new Date(now.getTime() + s * 1000);

let bookings: InMemoryBookings;
let team: FakeBookingTeam;
let operators: FakeBookingOperators;
let updates: BookingUpdates;
let seq = 0;

const put = (n: number, o: { orgId?: string; customerId?: string } = {}) => {
  const b = Booking.create({
    id: id(n),
    referenceNo: `SRN-2612-${String(n).padStart(4, '0')}`,
    customerId: o.customerId ?? CUSTOMER,
    orgId: o.orgId ?? ORG,
    services: [{ listingId: '0190a000-0000-7000-8000-0000000000d1', title: 'AC cleaning', quantity: 1, unitPrice: 150_000, hours: 1 }],
    startsAt: sec(86_400),
    endsAt: sec(90_000),
    allDay: false,
    adminFee: { amount: 5_000, waived: true },
    address: { address: 'Jl. Melati 12, Bekasi', lat: -6.24, lng: 106.99 },
    now: sec(-86_400),
  });
  bookings.rows.set(id(n), b);
  return id(n);
};
/** A status change of booking n at `s` seconds from now, with the next change id. */
const changed = (bookingId: string, to: BookingStatus, s: number) => {
  const changeId = change(++seq);
  bookings.history.set(bookingId, [
    ...(bookings.history.get(bookingId) ?? []),
    { id: changeId, from: 'pending', to, actorKind: 'system', actorId: null, actorRole: null, reason: null, reasonCode: null, mediaId: null, at: sec(s) },
  ]);
  return changeId;
};
const customer = (userId = CUSTOMER) => ({ userId, kind: 'customer' as const, sessionId: '0190a000-0000-7000-8000-000000000501' });
const member = (role: ProviderMemberRole, orgId = ORG, userId = '0190a000-0000-7000-8000-000000000d01') => ({ userId, orgId, role });
const ids = (page: { items: { id: string }[] }) => page.items.map((u) => u.id);
const codeOf = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return e instanceof RuleViolationError ? e.code : (e as Error).constructor.name;
  }
  return 'no error';
};

beforeEach(() => {
  seq = 0;
  bookings = new InMemoryBookings();
  team = new FakeBookingTeam();
  team.people.push({ orgId: ORG, memberId: OP, userId: OP_USER, name: 'Budi' });
  operators = new FakeBookingOperators();
  updates = new BookingUpdates(bookings, team, operators, { now: () => now });
});

describe('the updates feed', () => {
  it("gives the customer their own bookings' changes after the last one seen, oldest first", async () => {
    const a = put(1);
    const b = put(2);
    const other = put(3, { customerId: OTHER_CUSTOMER });
    const seen = changed(a, 'booked', -600);
    const missed1 = changed(b, 'booked', -300);
    changed(other, 'booked', -200);
    const missed2 = changed(a, 'cancelled', -100);
    const page = await updates.forCustomer(customer(), { after: seen, limit: 100 });
    expect(ids(page)).toEqual([missed1, missed2]);
    expect(page.items[0]).toEqual({ id: missed1, bookingId: b, from: 'pending', to: 'booked', at: sec(-300).toISOString() });
    expect(page.nextCursor).toBeNull();
  });

  it('looks a few seconds back, so a change saved late is not missed (it may come twice)', async () => {
    const a = put(1);
    const seen = changed(a, 'booked', -100);
    const lateSaved = changed(a, 'on_the_way', -100 - UPDATES_LOOKBACK_MS / 1000 + 1);
    const tooEarly = changed(a, 'pending', -100 - UPDATES_LOOKBACK_MS / 1000 - 1);
    const page = await updates.forCustomer(customer(), { after: seen, limit: 100 });
    expect(ids(page)).toContain(lateSaved);
    // The one the app named is left out: it has that one.
    expect(ids(page)).not.toContain(seen);
    expect(ids(page)).not.toContain(tooEarly);
  });

  it('pages with a cursor', async () => {
    const a = put(1);
    const seen = changed(a, 'booked', -1000);
    const later = [1, 2, 3].map((i) => changed(a, 'booked', -500 + i));
    const first = await updates.forCustomer(customer(), { after: seen, limit: 2 });
    expect(ids(first)).toEqual(later.slice(0, 2));
    const rest = await updates.forCustomer(customer(), { cursor: first.nextCursor!, limit: 2 });
    expect(ids(rest)).toEqual(later.slice(2));
    expect(rest.nextCursor).toBeNull();
    expect(await codeOf(updates.forCustomer(customer(), { cursor: 'bad', limit: 2 }))).toBe('INVALID_CURSOR');
  });

  it('a full last page has no next page', async () => {
    const a = put(1);
    const seen = changed(a, 'booked', -1000);
    const later = [1, 2].map((i) => changed(a, 'booked', -500 + i));
    const page = await updates.forCustomer(customer(), { after: seen, limit: 2 });
    expect(ids(page)).toEqual(later);
    expect(page.nextCursor).toBeNull();
  });

  it('a page link older than a week means reload instead', async () => {
    const cursor = (at: Date) => Buffer.from(`${at.toISOString()}|${change(1)}`).toString('base64url');
    expect(await codeOf(updates.forCustomer(customer(), { cursor: cursor(sec(-8 * 86_400)), limit: 2 }))).toBe('UPDATES_UNAVAILABLE');
    expect(await codeOf(updates.forCustomer(customer(), { cursor: cursor(sec(-6 * 86_400)), limit: 2 }))).toBe('no error');
  });

  it('an unknown id, or one older than a week, means reload instead', async () => {
    const a = put(1);
    expect(await codeOf(updates.forCustomer(customer(), { after: change(999), limit: 10 }))).toBe('UPDATES_UNAVAILABLE');
    const old = changed(a, 'booked', -8 * 86_400);
    expect(await codeOf(updates.forCustomer(customer(), { after: old, limit: 10 }))).toBe('UPDATES_UNAVAILABLE');
    const recent = changed(a, 'booked', -6 * 86_400);
    expect(await codeOf(updates.forCustomer(customer(), { after: recent, limit: 10 }))).toBe('no error');
  });

  it("a change id from someone else's booking reveals nothing", async () => {
    const theirs = changed(put(1, { customerId: OTHER_CUSTOMER }), 'booked', -100);
    expect(await codeOf(updates.forCustomer(customer(), { after: theirs, limit: 10 }))).toBe('UPDATES_UNAVAILABLE');
  });

  it("the Owner and Admins get the business's changes", async () => {
    const a = put(1);
    const b = put(2, { customerId: OTHER_CUSTOMER });
    const elsewhere = put(3, { orgId: OTHER_ORG });
    const seen = changed(a, 'booked', -600);
    const one = changed(b, 'booked', -300);
    changed(elsewhere, 'booked', -200);
    expect(ids(await updates.forMember(member('admin'), { after: seen, limit: 100 }))).toEqual([one]);
    expect(ids(await updates.forMember(member('owner'), { after: seen, limit: 100 }))).toEqual([one]);
  });

  it('an operator gets only their own jobs', async () => {
    const mine = put(1);
    const notMine = put(2, { customerId: OTHER_CUSTOMER });
    operators.jobs.set(`${ORG}:${OP}`, [mine]);
    const seen = changed(mine, 'booked', -600);
    changed(notMine, 'booked', -300);
    const theirs = changed(mine, 'on_the_way', -100);
    expect(ids(await updates.forMember(member('operator', ORG, OP_USER), { after: seen, limit: 100 }))).toEqual([theirs]);
    expect(await codeOf(updates.forMember(member('operator', ORG, OP_USER), { after: changed(notMine, 'cancelled', -50), limit: 100 }))).toBe('UPDATES_UNAVAILABLE');
  });
});
