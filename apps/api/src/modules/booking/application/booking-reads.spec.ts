import { beforeEach, describe, expect, it } from 'vitest';
import type { BookingStatus, ProviderMemberRole } from '@sernus/contracts';
import { FakeBookingOperators, FakeBookingProviders, FakeBookingTeam, InMemoryBookings } from '../../../../test/fakes/booking.fakes.js';
import { FakeAccountNames } from '../../../../test/fakes/team.fakes.js';
import { FakeReviewFacts } from '../../../../test/fakes/reviews.fakes.js';
import { NotFoundError, RuleViolationError } from '../../../shared/domain/errors.js';
import { Booking, type RescheduleRequest, type StatusChange } from '../domain/booking.js';
import { BookingReads } from './booking-reads.js';

const ORG = '0190a000-0000-7000-8000-0000000000aa';
const OTHER_ORG = '0190a000-0000-7000-8000-0000000000ab';
const CUSTOMER = '0190a000-0000-7000-8000-000000000c01';
const OTHER_CUSTOMER = '0190a000-0000-7000-8000-000000000c02';
const ADMIN_USER = '0190a000-0000-7000-8000-000000000u01';
const OP_USER = '0190a000-0000-7000-8000-000000000u02';
const OP = '0190a000-0000-7000-8000-000000000m02';
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const now = new Date('2026-12-20T01:00:00Z'); // 08:00 WIB, Sunday 20 Dec
const id = (n: number) => `0190a000-0000-7000-8000-${String(n).padStart(12, '0')}`;

let bookings: InMemoryBookings;
let providers: FakeBookingProviders;
let team: FakeBookingTeam;
let operators: FakeBookingOperators;
let names: FakeAccountNames;
let reviews: FakeReviewFacts;
let reads: BookingReads;

const put = (n: number, status: BookingStatus, startsAt: Date, o: { orgId?: string; customerId?: string; reschedule?: RescheduleRequest } = {}) => {
  const b = Booking.create({
    id: id(n),
    referenceNo: `SRN-2612-${String(n).padStart(4, '0')}`,
    customerId: o.customerId ?? CUSTOMER,
    orgId: o.orgId ?? ORG,
    services: [{ listingId: '0190a000-0000-7000-8000-0000000000d1', title: 'AC cleaning', quantity: 2, unitPrice: 150_000, hours: 1 }],
    startsAt,
    endsAt: new Date(startsAt.getTime() + 2 * HOUR),
    allDay: false,
    adminFee: { amount: 5_000, waived: true },
    address: { address: 'Jl. Melati 12, Bekasi', lat: -6.24, lng: 106.99 },
    now: new Date(startsAt.getTime() - 48 * HOUR),
  });
  bookings.rows.set(id(n), Booking.restore({ ...b.snapshot(), status, version: 3, reschedule: o.reschedule ?? null }));
  return id(n);
};
const change = (bookingId: string, from: BookingStatus | null, to: BookingStatus, at: Date, by: Partial<StatusChange> = {}) => {
  const row: StatusChange = { id: `${bookingId}-${to}`, from, to, actorKind: 'member', actorId: ADMIN_USER, actorRole: 'admin', reason: null, reasonCode: null, mediaId: null, at, ...by };
  bookings.history.set(bookingId, [...(bookings.history.get(bookingId) ?? []), row]);
};
const waiting = (startsAt: Date): RescheduleRequest => ({
  id: id(900),
  status: 'pending',
  startsAt,
  endsAt: new Date(startsAt.getTime() + 2 * HOUR),
  allDay: false,
  requestedBy: CUSTOMER,
  requestedAt: now,
  answerBy: new Date(startsAt.getTime() - HOUR),
  decidedBy: null,
  decidedAt: null,
  reason: null,
});
const asCustomer = (userId = CUSTOMER) => ({ userId, kind: 'customer' as const, sessionId: '0190a000-0000-7000-8000-000000000501' });
const asMember = (role: ProviderMemberRole = 'admin', orgId = ORG, userId = ADMIN_USER) => ({ userId, orgId, role });
const at = (h: number) => new Date(now.getTime() + h * HOUR);
const ids = (page: { items: { id: string }[] }) => page.items.map((c) => c.id);

beforeEach(() => {
  bookings = new InMemoryBookings();
  providers = new FakeBookingProviders();
  providers.summaries.set(ORG, { name: 'Dingin AC', timeZone: 'Asia/Jakarta' });
  team = new FakeBookingTeam();
  team.people.push({ orgId: ORG, memberId: OP, userId: OP_USER, name: 'Budi' });
  operators = new FakeBookingOperators();
  names = new FakeAccountNames();
  names.names.set(CUSTOMER, 'Sari');
  names.names.set(ADMIN_USER, 'Rina');
  names.names.set(OP_USER, 'Budi');
  reviews = new FakeReviewFacts();
  reads = new BookingReads(bookings, providers, team, operators, names, reviews, { now: () => now });
});

describe('My Bookings (customer)', () => {
  it('Active lists Pending to On progress soonest first, only their own', async () => {
    const later = put(1, 'booked', at(48));
    const sooner = put(2, 'pending', at(24));
    const going = put(3, 'on_the_way', at(30));
    put(4, 'finished', at(-24));
    put(5, 'completed', at(-48));
    put(6, 'pending', at(10), { customerId: OTHER_CUSTOMER });
    const page = await reads.customerList(asCustomer(), { tab: 'active', filter: 'all', limit: 20 });
    expect(ids(page)).toEqual([sooner, going, later]);
    expect(page.nextCursor).toBeNull();
  });

  it('Payment due lists Finished; Past lists Completed and Cancelled newest first, filtered', async () => {
    const due = put(1, 'finished', at(-24));
    const old = put(2, 'completed', at(-96));
    const recent = put(3, 'cancelled', at(-48));
    const expired = put(4, 'expired', at(-30));
    const deposit = put(9, 'deposit_due', at(20));
    expect(ids(await reads.customerList(asCustomer(), { tab: 'payment_due', filter: 'all', limit: 20 }))).toEqual([due, deposit]);
    expect(ids(await reads.customerList(asCustomer(), { tab: 'active', filter: 'all', limit: 20 }))).toEqual([]);
    expect(ids(await reads.customerList(asCustomer(), { tab: 'past', filter: 'all', limit: 20 }))).toEqual([expired, recent, old]);
    expect(ids(await reads.customerList(asCustomer(), { tab: 'past', filter: 'completed', limit: 20 }))).toEqual([old]);
    expect(ids(await reads.customerList(asCustomer(), { tab: 'past', filter: 'cancelled', limit: 20 }))).toEqual([expired, recent]);
  });

  it('counts each tab and Past by filter, only their own (the chips and the Payment due dot)', async () => {
    put(1, 'pending', at(24));
    put(2, 'quote_requested', at(30));
    put(3, 'on_progress', at(-1));
    put(4, 'finished', at(-24));
    put(5, 'deposit_due', at(20));
    put(6, 'completed', at(-96));
    put(7, 'cancelled', at(-48));
    put(8, 'expired', at(-30));
    put(9, 'pending', at(10), { customerId: OTHER_CUSTOMER });
    put(10, 'completed', at(-10), { customerId: OTHER_CUSTOMER });
    expect(await reads.customerCounts(asCustomer())).toEqual({ active: 3, paymentDue: 2, past: { all: 3, completed: 1, cancelled: 2 } });
  });

  it('counts zero everywhere with no bookings', async () => {
    expect(await reads.customerCounts(asCustomer())).toEqual({ active: 0, paymentDue: 0, past: { all: 0, completed: 0, cancelled: 0 } });
  });

  it('pages with a cursor until the last page', async () => {
    const all = [1, 2, 3, 4, 5].map((n) => put(n, 'pending', at(10 + n)));
    const first = await reads.customerList(asCustomer(), { tab: 'active', filter: 'all', limit: 2 });
    expect(ids(first)).toEqual(all.slice(0, 2));
    const second = await reads.customerList(asCustomer(), { tab: 'active', filter: 'all', limit: 2, cursor: first.nextCursor! });
    expect(ids(second)).toEqual(all.slice(2, 4));
    const last = await reads.customerList(asCustomer(), { tab: 'active', filter: 'all', limit: 2, cursor: second.nextCursor! });
    expect(ids(last)).toEqual(all.slice(4));
    expect(last.nextCursor).toBeNull();
  });

  it('pages newest first in Past too', async () => {
    const all = [1, 2, 3].map((n) => put(n, 'completed', at(-10 * n)));
    const first = await reads.customerList(asCustomer(), { tab: 'past', filter: 'all', limit: 2 });
    expect(ids(first)).toEqual(all.slice(0, 2));
    const rest = await reads.customerList(asCustomer(), { tab: 'past', filter: 'all', limit: 2, cursor: first.nextCursor! });
    expect(ids(rest)).toEqual(all.slice(2));
  });

  it('refuses a cursor it did not make', async () => {
    const tampered = Buffer.from(`2026-12-20|${id(1)}`).toString('base64url');
    await expect(reads.customerList(asCustomer(), { tab: 'active', filter: 'all', limit: 2, cursor: tampered })).rejects.toMatchObject({ code: 'INVALID_CURSOR' });
    await expect(reads.customerList(asCustomer(), { tab: 'active', filter: 'all', limit: 2, cursor: 'nonsense' })).rejects.toMatchObject({ code: 'INVALID_CURSOR' });
    await expect(reads.customerList(asCustomer(), { tab: 'active', filter: 'all', limit: 2, cursor: 'nonsense' })).rejects.toBeInstanceOf(RuleViolationError);
  });

  it('a card has the provider, the confirm-by time, a waiting request and how it was cancelled', async () => {
    const pending = put(1, 'pending', at(24));
    const moving = put(2, 'booked', at(30), { reschedule: waiting(at(50)) });
    const gone = put(3, 'cancelled', at(-24));
    change(gone, 'pending', 'cancelled', at(-30), { actorKind: 'system', actorId: null, actorRole: null });
    const active = await reads.customerList(asCustomer(), { tab: 'active', filter: 'all', limit: 20 });
    const [p, m] = active.items;
    expect(p).toMatchObject({ id: pending, provider: { orgId: ORG, name: 'Dingin AC' }, confirmBy: at(23).toISOString(), total: 300_000, reschedule: null, cancellation: null });
    expect(p!.services).toEqual([{ id: '0190a000-0000-7000-8000-0000000000d1', title: 'AC cleaning', quantity: 2, unitPrice: 150_000, hours: 1 }]);
    expect(p).not.toHaveProperty('adminFee');
    expect(m).toMatchObject({ id: moving, confirmBy: null, reschedule: { status: 'pending', startsAt: at(50).toISOString(), answerBy: at(49).toISOString() } });
    const past = await reads.customerList(asCustomer(), { tab: 'past', filter: 'all', limit: 20 });
    expect(past.items[0]).toMatchObject({ id: gone, cancellation: 'auto_cancelled' });
  });
});

describe('booking detail (customer)', () => {
  it('shows the steps with who and when, the operator and no admin fee', async () => {
    const b = put(1, 'on_the_way', at(1));
    change(b, null, 'pending', at(-48), { actorKind: 'customer', actorId: CUSTOMER, actorRole: null });
    change(b, 'pending', 'booked', at(-40));
    change(b, 'booked', 'on_the_way', at(0), { actorId: OP_USER, actorRole: 'operator' });
    operators.operators.set(b, OP);
    const d = await reads.customerDetail(asCustomer(), b);
    expect(d).toMatchObject({ id: b, referenceNo: 'SRN-2612-0001', version: 3, step: 3, operator: { name: 'Budi' }, cancellation: null, reschedule: null });
    expect(d.timeline.map((s) => [s.status, s.at, s.by?.name ?? null])).toEqual([
      ['pending', at(-48).toISOString(), 'Sari'],
      ['booked', at(-40).toISOString(), 'Rina'],
      ['on_the_way', at(0).toISOString(), 'Budi'],
      ['on_progress', null, null],
      ['finished', null, null],
      ['completed', null, null],
    ]);
    expect(d.timeline[1]!.by).toEqual({ kind: 'member', name: 'Rina', role: 'admin' });
    expect(d).not.toHaveProperty('adminFee');
  });

  it('a quote request: Step 1 of 7 from Requested', async () => {
    const b = put(1, 'quote_requested', at(72));
    const row = bookings.rows.get(b)!;
    bookings.rows.set(b, Booking.restore({ ...row.snapshot(), type: 'quote' }));
    change(b, null, 'quote_requested', at(-2), { actorKind: 'customer', actorId: CUSTOMER, actorRole: null });
    const d = await reads.customerDetail(asCustomer(), b);
    expect(d.step).toBe(1);
    expect(d.timeline.map((s) => s.status)).toEqual(['quote_requested', 'quote_sent', 'deposit_due', 'booked', 'on_progress', 'finished', 'completed']);
  });

  it('names the operator only once Booked, and says who cancelled and why', async () => {
    const b = put(1, 'cancelled', at(-24));
    change(b, 'booked', 'cancelled', at(-30), { reason: 'Our van broke down' });
    operators.operators.set(b, OP);
    const d = await reads.customerDetail(asCustomer(), b);
    expect(d.step).toBeNull();
    expect(d.cancellation).toEqual({ kind: 'by_provider', at: at(-30).toISOString(), by: { kind: 'member', name: 'Rina', role: 'admin' }, reasonCode: null, reason: 'Our van broke down', photoMediaId: null });
    const p = put(2, 'pending', at(24));
    operators.operators.set(p, OP);
    expect((await reads.customerDetail(asCustomer(), p)).operator).toBeNull();
  });

  it('shows the latest reschedule request, even an answered one', async () => {
    const b = put(1, 'booked', at(24));
    bookings.requests.set(id(901), { ...waiting(at(40)), id: id(901), status: 'declined', decidedAt: at(-1), decidedBy: ADMIN_USER, reason: 'Fully booked then', bookingId: b });
    const d = await reads.customerDetail(asCustomer(), b);
    expect(d.reschedule).toMatchObject({ id: id(901), status: 'declined', reason: 'Fully booked then', decidedAt: at(-1).toISOString() });
  });

  it("is not found for another customer's booking", async () => {
    const b = put(1, 'pending', at(24));
    await expect(reads.customerDetail(asCustomer(OTHER_CUSTOMER), b)).rejects.toBeInstanceOf(NotFoundError);
    await expect(reads.customerDetail(asCustomer(), id(77))).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('reviews on customer cards (roadmap 11.1)', () => {
  it('a Completed card has the stars given, or until when Leave a review shows (30 days)', async () => {
    const open = put(1, 'completed', at(-48));
    change(open, 'finished', 'completed', at(-10));
    const rated = put(2, 'completed', at(-72));
    change(rated, 'finished', 'completed', at(-60));
    reviews.bookings.set(rated, 4);
    const closed = put(3, 'completed', at(-40 * 24));
    change(closed, 'finished', 'completed', at(-30 * 24 - 1));
    const cancelled = put(4, 'cancelled', at(-24));
    const page = await reads.customerList(asCustomer(), { tab: 'past', filter: 'all', limit: 20 });
    const review = new Map(page.items.map((c) => [c.id, c.review]));
    expect(review.get(open)).toEqual({ rating: null, openUntil: new Date(at(-10).getTime() + 30 * DAY).toISOString() });
    expect(review.get(rated)).toEqual({ rating: 4, openUntil: null });
    expect(review.get(closed)).toEqual({ rating: null, openUntil: null });
    expect(review.get(cancelled)).toBeNull();
  });

  it('the detail says the same; other statuses have none', async () => {
    const done = put(1, 'completed', at(-48));
    change(done, 'finished', 'completed', at(-10));
    expect((await reads.customerDetail(asCustomer(), done)).review).toEqual({ rating: null, openUntil: new Date(at(-10).getTime() + 30 * DAY).toISOString() });
    const due = put(2, 'finished', at(-24));
    expect((await reads.customerDetail(asCustomer(), due)).review).toBeNull();
  });
});

describe('booking inbox (provider)', () => {
  it('New holds Pending and Booked with a request waiting; Scheduled the other Booked', async () => {
    const pending = put(1, 'pending', at(30));
    const asked = put(2, 'booked', at(20), { reschedule: waiting(at(60)) });
    const plain = put(3, 'booked', at(10));
    put(4, 'pending', at(5), { orgId: OTHER_ORG });
    expect(ids(await reads.providerList(asMember(), { tab: 'new', limit: 20 }))).toEqual([asked, pending]);
    expect(ids(await reads.providerList(asMember(), { tab: 'scheduled', limit: 20 }))).toEqual([plain]);
  });

  it('Active, Payment and Past', async () => {
    const going = put(1, 'on_the_way', at(1));
    const working = put(2, 'on_progress', at(-1));
    const due = put(3, 'finished', at(-5));
    const done = put(4, 'completed', at(-50));
    const off = put(5, 'cancelled', at(-20));
    expect(ids(await reads.providerList(asMember(), { tab: 'active', limit: 20 }))).toEqual([working, going]);
    expect(ids(await reads.providerList(asMember(), { tab: 'payment', limit: 20 }))).toEqual([due]);
    expect(ids(await reads.providerList(asMember(), { tab: 'past', limit: 20 }))).toEqual([off, done]);
  });

  it('a card has the reference, the customer and the operator', async () => {
    const b = put(1, 'booked', at(10));
    operators.operators.set(b, OP);
    const page = await reads.providerList(asMember(), { tab: 'scheduled', limit: 20 });
    expect(page.items[0]).toMatchObject({ id: b, referenceNo: 'SRN-2612-0001', customer: { name: 'Sari' }, operator: { memberId: OP, name: 'Budi' } });
    expect(page.items[0]!.services).toEqual([{ id: '0190a000-0000-7000-8000-0000000000d1', title: 'AC cleaning', quantity: 2, unitPrice: 150_000, hours: 1 }]);
  });

  it('the detail adds the admin fee snapshot; another business gets not found', async () => {
    const b = put(1, 'pending', at(24));
    change(b, null, 'pending', at(-48), { actorKind: 'customer', actorId: CUSTOMER, actorRole: null });
    const d = await reads.providerDetail(asMember(), b);
    expect(d).toMatchObject({ id: b, adminFee: 5_000, adminFeeWaived: true, step: 1, customer: { name: 'Sari' }, operator: null });
    await expect(reads.providerDetail(asMember('owner', OTHER_ORG), b)).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('My jobs (operator)', () => {
  const mine = (...bookingIds: string[]) => operators.jobs.set(`${ORG}:${OP}`, bookingIds);
  const me = asMember('operator', ORG, OP_USER);

  it("Today has today's Booked (business time) and jobs under way; Upcoming the later ones", async () => {
    const tonight = put(1, 'booked', new Date('2026-12-20T15:00:00Z')); // 22:00 WIB today
    const tomorrow = put(2, 'booked', new Date('2026-12-20T17:30:00Z')); // 00:30 WIB tomorrow
    const going = put(3, 'on_the_way', at(1));
    const late = put(4, 'on_progress', at(-30));
    put(5, 'booked', at(5)); // not theirs
    mine(tonight, tomorrow, going, late);
    const today = await reads.operatorJobs(me, { tab: 'today' });
    expect(today.map((j) => j.id)).toEqual([late, going, tonight]);
    expect(today[0]).toMatchObject({ referenceNo: 'SRN-2612-0004', customer: { name: 'Sari' }, address: { address: 'Jl. Melati 12, Bekasi' }, ending: null });
    // Operators see the services without prices (P02).
    expect(today[0]!.services).toEqual([{ id: '0190a000-0000-7000-8000-0000000000d1', title: 'AC cleaning', quantity: 2, hours: 1 }]);
    expect((await reads.operatorJobs(me, { tab: 'upcoming' })).map((j) => j.id)).toEqual([tomorrow]);
  });

  it("uses the business's date, not UTC's, just after midnight in Bekasi", async () => {
    const early = new Date('2026-12-19T18:00:00Z'); // 01:00 WIB, 20 Dec; still 19 Dec in UTC
    const morning = put(1, 'booked', new Date('2026-12-20T02:00:00Z')); // 09:00 WIB, 20 Dec
    mine(morning);
    const atNight = new BookingReads(bookings, providers, team, operators, names, reviews, { now: () => early });
    expect((await atNight.operatorJobs(me, { tab: 'today' })).map((j) => j.id)).toEqual([morning]);
    expect(await atNight.operatorJobs(me, { tab: 'upcoming' })).toEqual([]);
  });

  it('Done has the last 30 days, newest first, with how each ended', async () => {
    const due = put(1, 'finished', at(-5));
    const paid = put(2, 'completed', at(-50));
    const byCustomer = put(3, 'cancelled', at(-20));
    const declined = put(4, 'cancelled', at(-30));
    const old = put(5, 'completed', new Date(now.getTime() - 31 * DAY));
    change(byCustomer, 'booked', 'cancelled', at(-40), { actorKind: 'customer', actorId: CUSTOMER, actorRole: null, reasonCode: 'changed_plans' });
    change(declined, 'pending', 'cancelled', at(-45));
    mine(due, paid, byCustomer, declined, old);
    const done = await reads.operatorJobs(me, { tab: 'done' });
    expect(done.map((j) => [j.id, j.ending])).toEqual([
      [due, 'waiting_for_payment'],
      [byCustomer, 'cancelled_by_customer'],
      [declined, 'cancelled_by_provider'],
      [paid, 'completed'],
    ]);
  });

  it('asks dispatch for jobs since 30 days ago, and is empty for someone not on the team', async () => {
    let since: Date | null = null;
    operators.jobsOf = async (_o, _m, s) => {
      since = s;
      return [];
    };
    await reads.operatorJobs(me, { tab: 'done' });
    expect(since).toEqual(new Date(now.getTime() - 30 * DAY));
    expect(await reads.operatorJobs(asMember('operator', ORG, '0190a000-0000-7000-8000-000000000u99'), { tab: 'today' })).toEqual([]);
  });
});
