import { beforeEach, describe, expect, it } from 'vitest';
import { rooms, SocketEvent, type LocationPoint } from '@sernus/contracts';
import { FakeRealtime } from '../../../../test/fakes/chat.fakes.js';
import { FakeUnitOfWork } from '../../../../test/fakes/scheduling.fakes.js';
import { FakeLatestPositions, FakeTrackingBookings, FakeTrackingSignals, FakeTrackingTokens, InMemoryTracking } from '../../../../test/fakes/tracking.fakes.js';
import { RuleViolationError } from '../../../shared/domain/errors.js';
import { Trips } from './trips.js';

const ORG = '0190a000-0000-7000-8000-0000000000aa';
const B1 = '0190a000-0000-7000-8000-0000000000b1';
const B2 = '0190a000-0000-7000-8000-0000000000b2';
const CUSTOMER = '0190a000-0000-7000-8000-000000000c01';
const OP_USER = '0190a000-0000-7000-8000-000000000e01';
const OP_MEMBER = '0190a000-0000-7000-8000-000000000f01';
const OTHER_USER = '0190a000-0000-7000-8000-000000000e02';
const PIN = { lat: -6.2383, lng: 106.9756 };
const T0 = new Date('2026-12-20T02:00:00Z');
const plus = (s: number) => new Date(T0.getTime() + s * 1000);
/** The booking starts an hour after the trip. */
const STARTS = plus(3600);
/** About `km` north of the pin. */
const north = (km: number) => ({ lat: PIN.lat + km / 111.2, lng: PIN.lng });
const point = (id: string, s: number, km = 5): LocationPoint => ({ clientPointId: id, ...north(km), accuracy: 8, recordedAt: plus(s).toISOString() });
const operator = { userId: OP_USER, orgId: ORG, role: 'operator' as const };

let repo: InMemoryTracking;
let latest: FakeLatestPositions;
let bookings: FakeTrackingBookings;
let realtime: FakeRealtime;
let signals: FakeTrackingSignals;
let tokens: FakeTrackingTokens;
let now: Date;
let trips: Trips;

const codeOf = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return e instanceof RuleViolationError ? e.code : (e as Error).constructor.name;
  }
  return 'no error';
};

beforeEach(() => {
  repo = new InMemoryTracking();
  latest = new FakeLatestPositions();
  bookings = new FakeTrackingBookings();
  bookings.trip = { orgId: ORG, customerId: CUSTOMER, operatorMemberId: OP_MEMBER, destination: PIN, startsAt: STARTS };
  bookings.statuses.set(B1, 'booked');
  realtime = new FakeRealtime();
  signals = new FakeTrackingSignals();
  now = T0;
  tokens = new FakeTrackingTokens(() => now);
  trips = new Trips(repo, latest, tokens, bookings, signals, realtime, new FakeUnitOfWork(), { now: () => now });
});

const start = async () => trips.start(operator, B1, { version: 1, point: point('p0', -10) });
const session = async () => (await repo.sessionOf(B1))!;
const tokenFor = async () => (await tokens.verify(`tracking|${(await session()).id}|${B1}|${OP_USER}`));

describe('start (On the way)', () => {
  it('moves the booking, opens the trip with its first point, then sends the position and gives a tracking token', async () => {
    const result = await start();
    expect(result.booking).toEqual({ id: B1, status: 'on_the_way', version: 2, operatorMemberId: OP_MEMBER });
    const s = await session();
    expect(s).toMatchObject({ bookingId: B1, orgId: ORG, customerId: CUSTOMER, operatorUserId: OP_USER, destination: PIN, startedAt: T0, endedAt: null, lastPointAt: plus(-10), lastReceivedAt: T0 });
    expect(result.tracking).toEqual({ sessionId: s.id, token: `tracking|${s.id}|${B1}|${OP_USER}`, expiresAt: plus(7200).toISOString() });
    expect(await repo.pointsOf(s.id)).toMatchObject([{ clientPointId: 'p0', accuracy: 8 }]);
    expect(realtime.sent).toHaveLength(1);
    const sent = realtime.sent[0]!;
    expect(sent.rooms).toEqual([rooms.booking(B1)]);
    expect(sent.event).toBe(SocketEvent.LocationUpdated);
    expect(sent.payload).toMatchObject({ bookingId: B1, accuracy: 8, recordedAt: plus(-10).toISOString() });
    const { distanceMeters, etaAt } = sent.payload as { distanceMeters: number; etaAt: string };
    expect(distanceMeters).toBeGreaterThan(4_950);
    expect(distanceMeters).toBeLessThan(5_050);
    expect(new Date(etaAt).getTime()).toBeGreaterThan(plus(15 * 60).getTime());
  });

  it('a first point timed outside the trip is refused before the booking moves', async () => {
    expect(await codeOf(trips.start(operator, B1, { version: 1, point: point('p0', -301) }))).toBe('INVALID_POINT');
    expect(await codeOf(trips.start(operator, B1, { version: 1, point: point('p0', 121) }))).toBe('INVALID_POINT');
    expect(bookings.started).toHaveLength(0);
  });

  it('a refusal from the booking (too early, not assigned) opens nothing and sends nothing', async () => {
    bookings.refuse = new RuleViolationError('TRIP_TOO_EARLY', 'too early');
    expect(await codeOf(start())).toBe('TRIP_TOO_EARLY');
    expect(repo.sessions.size).toBe(0);
    expect(realtime.sent).toHaveLength(0);
  });
});

describe('record (points in batches)', () => {
  beforeEach(async () => {
    await start();
    realtime.sent = [];
  });

  it('stores timely points, sends only the newest, and counts what was rejected', async () => {
    now = plus(60);
    const result = await trips.record(await tokenFor(), B1, { points: [point('p1', 20, 4), point('p2', 50, 3), point('old', -400), point('ahead', 300)] });
    expect(result).toEqual({ accepted: 2, duplicates: 0, rejected: 2 });
    expect((await repo.pointsOf((await session()).id)).map((p) => p.clientPointId)).toEqual(['p0', 'p1', 'p2']);
    expect(realtime.sent).toHaveLength(1);
    expect(realtime.sent[0]!.payload).toMatchObject({ recordedAt: plus(50).toISOString() });
    expect(await session()).toMatchObject({ lastPointAt: plus(50), lastReceivedAt: plus(60) });
  });

  it('a batch sent again is stored once and sends nothing', async () => {
    now = plus(60);
    const batch = { points: [point('p1', 20), point('p2', 50)] };
    await trips.record(await tokenFor(), B1, batch);
    realtime.sent = [];
    expect(await trips.record(await tokenFor(), B1, batch)).toEqual({ accepted: 0, duplicates: 2, rejected: 0 });
    expect(realtime.sent).toHaveLength(0);
  });

  it('the same point twice in one batch counts once', async () => {
    now = plus(60);
    expect(await trips.record(await tokenFor(), B1, { points: [point('p1', 20), point('p1', 20)] })).toEqual({ accepted: 1, duplicates: 1, rejected: 0 });
  });

  it('a late batch with older points never moves the marker back', async () => {
    now = plus(120);
    await trips.record(await tokenFor(), B1, { points: [point('p2', 100, 2)] });
    realtime.sent = [];
    expect(await trips.record(await tokenFor(), B1, { points: [point('p1', 40, 4)] })).toMatchObject({ accepted: 1 });
    expect(realtime.sent).toHaveLength(0);
    expect((await latest.get(B1))?.clientPointId).toBe('p2');
    expect((await session()).lastPointAt).toEqual(plus(100));
  });

  it('more than 2 minutes without a point is logged as a gap', async () => {
    now = plus(400);
    await trips.record(await tokenFor(), B1, { points: [point('p1', 30), point('p2', 330)] });
    expect(signals.gaps).toEqual([{ sessionId: (await session()).id, bookingId: B1, seconds: 300 }]);
    await trips.record(await tokenFor(), B1, { points: [point('p3', 390)] });
    expect(signals.gaps).toHaveLength(1);
  });

  it('a token for another booking is refused; another trip’s session is not found', async () => {
    expect(await codeOf(trips.record(await tokenFor(), B2, { points: [point('p1', 20)] }))).toBe('ForbiddenError');
    expect(await codeOf(trips.record({ sessionId: '0190a000-0000-7000-8000-000000000999', bookingId: B1, userId: OP_USER }, B1, { points: [point('p1', 20)] }))).toBe('NotFoundError');
  });

  it('a token whose holder is no longer this trip’s team member is refused, and so is a token naming someone else', async () => {
    bookings.members.delete(`${ORG}:${OP_USER}`);
    expect(await codeOf(trips.record(await tokenFor(), B1, { points: [point('p1', 20)] }))).toBe('ForbiddenError');
    expect(await codeOf(trips.renewToken(operator, B1))).toBe('NotFoundError');
    bookings.members.set(`${ORG}:${OTHER_USER}`, OP_MEMBER);
    expect(await codeOf(trips.record({ ...(await tokenFor()), userId: OTHER_USER }, B1, { points: [point('p1', 20)] }))).toBe('ForbiddenError');
  });

  it('once the booking left On the way, points are refused even before the trip is closed', async () => {
    bookings.statuses.set(B1, 'on_progress');
    expect(await codeOf(trips.record(await tokenFor(), B1, { points: [point('p1', 20)] }))).toBe('TRACKING_ENDED');
    await trips.end({ bookingId: B1, from: 'on_the_way', to: 'on_progress' }, plus(30));
    bookings.statuses.set(B1, 'on_the_way');
    expect(await codeOf(trips.record(await tokenFor(), B1, { points: [point('p1', 20)] }))).toBe('TRACKING_ENDED');
  });
});

describe('renew the token', () => {
  it('the trip’s operator gets a new token while On the way; anyone else is not found', async () => {
    await start();
    now = plus(3600);
    expect(await trips.renewToken(operator, B1)).toMatchObject({ sessionId: (await session()).id, expiresAt: plus(3600 + 7200).toISOString() });
    expect(await codeOf(trips.renewToken({ ...operator, userId: OTHER_USER }, B1))).toBe('NotFoundError');
    expect(await codeOf(trips.renewToken({ ...operator, orgId: '0190a000-0000-7000-8000-0000000000bb' }, B1))).toBe('NotFoundError');
    expect(await codeOf(trips.renewToken(operator, B2))).toBe('NotFoundError');
  });

  it('after the trip ended it is refused', async () => {
    await start();
    await trips.end({ bookingId: B1, from: 'on_the_way', to: 'on_progress' }, plus(30));
    expect(await codeOf(trips.renewToken(operator, B1))).toBe('TRACKING_ENDED');
  });
});

describe('end (the booking left On the way)', () => {
  it('closes the trip with its distance, clears the position and tells the screens and the operator to stop', async () => {
    await start();
    now = plus(120);
    await trips.record(await tokenFor(), B1, { points: [point('p1', 30, 4), point('p2', 60, 3)] });
    realtime.sent = [];
    await trips.end({ bookingId: B1, from: 'on_the_way', to: 'on_progress' }, plus(130));
    const s = await session();
    expect(s).toMatchObject({ endedAt: plus(130), endedAs: 'on_progress', pointCount: 3 });
    expect(s.travelledMeters).toBeGreaterThan(1_990);
    expect(s.travelledMeters).toBeLessThan(2_010);
    expect(await latest.get(B1)).toBeNull();
    expect(realtime.sent).toEqual([{ rooms: [rooms.booking(B1), rooms.user(OP_USER)], event: SocketEvent.TrackingStopped, payload: { bookingId: B1, status: 'on_progress' } }]);
  });

  it('the start’s own change (Booked → On the way) leaves the trip open', async () => {
    await start();
    await trips.end({ bookingId: B1, from: 'booked', to: 'on_the_way' }, plus(1));
    expect((await session()).endedAt).toBeNull();
    expect(await latest.get(B1)).not.toBeNull();
  });

  it('runs again harmlessly, and ignores other status changes', async () => {
    await start();
    await trips.end({ bookingId: B1, from: 'on_the_way', to: 'cancelled' }, plus(30));
    await trips.end({ bookingId: B1, from: 'on_the_way', to: 'cancelled' }, plus(90));
    expect((await session()).endedAt).toEqual(plus(30));
    realtime.sent = [];
    await trips.end({ bookingId: B2, from: 'booked', to: 'cancelled' }, plus(30));
    await trips.end({ bookingId: B2, from: 'on_the_way', to: 'cancelled' }, plus(30));
    expect(realtime.sent).toHaveLength(0);
  });
});

describe('view (the On the way screens)', () => {
  const customer = { user: { userId: CUSTOMER, kind: 'customer' as const, sessionId: 's' }, member: null };

  it('the customer sees the last point, distance and ETA; stale after 2 minutes without a point', async () => {
    bookings.watchers.add(`${CUSTOMER}:${B1}`);
    await start();
    now = plus(60);
    const view = await trips.view(customer, B1);
    expect(view).toMatchObject({ bookingId: B1, status: 'active', startedAt: T0.toISOString(), endedAt: null, lastPoint: { accuracy: 8, recordedAt: plus(-10).toISOString() }, stale: false, travelledMeters: null });
    expect(view.distanceMeters).toBeGreaterThan(4_950);
    expect(view.etaAt).not.toBeNull();
    now = plus(120);
    expect((await trips.view(customer, B1)).stale).toBe(false);
    now = plus(121);
    expect((await trips.view(customer, B1)).stale).toBe(true);
  });

  it('falls back to the stored last point when the kept position is gone', async () => {
    bookings.watchers.add(`${CUSTOMER}:${B1}`);
    await start();
    await latest.clear(B1);
    expect((await trips.view(customer, B1)).lastPoint).toMatchObject({ recordedAt: plus(-10).toISOString() });
  });

  it('after the trip: the summary, no ETA', async () => {
    bookings.watchers.add(`${CUSTOMER}:${B1}`);
    await start();
    await trips.end({ bookingId: B1, from: 'on_the_way', to: 'on_progress' }, plus(600));
    now = plus(900);
    expect(await trips.view(customer, B1)).toMatchObject({ status: 'ended', endedAt: plus(600).toISOString(), distanceMeters: null, etaAt: null, stale: false, travelledMeters: 0 });
  });

  it('not found for someone who may not watch, or before any trip', async () => {
    expect(await codeOf(trips.view(customer, B1))).toBe('NotFoundError');
    bookings.watchers.add(`${CUSTOMER}:${B1}`);
    expect(await codeOf(trips.view(customer, B1))).toBe('NotFoundError');
  });
});

describe('housekeeping', () => {
  it('deletes raw points after 30 days and counts silent trips', async () => {
    await start();
    expect(await trips.silentTrips()).toBe(0);
    now = plus(121);
    expect(await trips.silentTrips()).toBe(1);
    now = new Date(T0.getTime() + 30 * 86_400_000 - 11_000);
    expect(await trips.deleteOldPoints()).toBe(0);
    now = new Date(T0.getTime() + 30 * 86_400_000 - 9_000);
    expect(await trips.deleteOldPoints()).toBe(1);
  });
});


describe('arrivals for the profile’s On-time rate (owner decided 2027-02-13)', () => {
  it('counts the business’s trips that reached the job, and those never flagged Running late', async () => {
    await start();
    const base = await session();
    const trip = (id: string, changes: Partial<typeof base>) => repo.sessions.set(id, { ...base, id, ...changes });
    repo.sessions.clear();
    trip('t1', { endedAt: plus(900), endedAs: 'on_progress', lateNotifiedAt: null });
    trip('t2', { endedAt: plus(900), endedAs: 'on_progress', lateNotifiedAt: plus(600) });
    trip('t3', { endedAt: plus(900), endedAs: 'on_progress', lateNotifiedAt: null });
    // Cancelled on the way, still on the road, or another business's: not counted.
    trip('t4', { endedAt: plus(900), endedAs: 'cancelled', lateNotifiedAt: null });
    trip('t5', { endedAt: null, endedAs: null, lateNotifiedAt: null });
    trip('t6', { orgId: '0190a000-0000-7000-8000-0000000000ab', endedAt: plus(900), endedAs: 'on_progress', lateNotifiedAt: null });
    expect(await trips.arrivalsOf(ORG)).toEqual({ trips: 3, onTime: 2 });
  });
});

describe('arrival and running late (8.3)', () => {
  const near = (id: string, s: number, metres: number): LocationPoint => point(id, s, metres / 1000);
  const record = async (points: LocationPoint[]) => trips.record(await tokenFor(), B1, { points });

  it('the trip starts with its late time: 30 minutes past the later of the first ETA and the start', async () => {
    await start();
    // 5 km at the start: ETA about 17 minutes in, before the booking's start, so the start counts.
    expect(await session()).toMatchObject({ startsAt: STARTS, arrivedAt: null, lateAt: plus(3600 + 1800), lateNotifiedAt: null });
    bookings.trip.startsAt = plus(60);
    repo.sessions.clear();
    await start();
    const late = (await session()).lateAt.getTime();
    expect(late).toBeGreaterThan(plus(60 + 1800).getTime());
  });

  it('arrived is when the server got the first precise point within 100 m, never the phone\'s time; the earliest is kept', async () => {
    await start();
    // Timed back at the trip's start, received at +700 s: arrival is +700 s, so a point can't be dated back.
    now = plus(700);
    await record([near('p1', 0, 50), near('p2', 600, 400)]);
    expect((await session()).arrivedAt).toEqual(plus(700));
    now = plus(800);
    await record([near('p3', 790, 20)]);
    expect((await session()).arrivedAt).toEqual(plus(700));
  });

  it('a vague point (accuracy over 100 m, or none) at the address does not count as arrived', async () => {
    await start();
    now = plus(700);
    const { accuracy: _dropped, ...noAccuracy } = near('p2', 695, 20);
    await record([{ ...near('p1', 690, 20), accuracy: 150 }, noAccuracy]);
    expect((await session()).arrivedAt).toBeNull();
  });

  it('a precise first point at the address counts from the start, by the server\'s clock', async () => {
    await trips.start(operator, B1, { version: 1, point: near('q0', -10, 30) });
    expect((await session()).arrivedAt).toEqual(T0);
  });

  it('the view says when they arrived, when Customer not there opens and whether the trip is running late', async () => {
    bookings.watchers.add(`${CUSTOMER}:${B1}`);
    const viewer = { user: { userId: CUSTOMER, kind: 'customer' as const, sessionId: 's' }, member: null };
    await start();
    expect(await trips.view(viewer, B1)).toMatchObject({ arrivedAt: null, customerNotThereFrom: null, lateAt: plus(5400).toISOString(), runningLate: false });
    now = plus(5399);
    expect((await trips.view(viewer, B1)).runningLate).toBe(false);
    now = plus(5400);
    expect((await trips.view(viewer, B1)).runningLate).toBe(true);
    // Arrived (late): the wait counts from the arrival, and no longer running late.
    await record([near('p1', 5390, 50)]);
    expect(await trips.view(viewer, B1)).toMatchObject({ arrivedAt: plus(5400).toISOString(), customerNotThereFrom: plus(5400 + 1800).toISOString(), runningLate: false });
    await trips.end({ bookingId: B1, from: 'on_the_way', to: 'on_progress' }, now);
    expect((await trips.view(viewer, B1)).runningLate).toBe(false);
  });

  it('Customer not there goes to the booking with the open trip\'s arrival time, or none', async () => {
    const body = { version: 2, mediaId: '0190a000-0000-7000-8000-000000000a01' };
    await trips.customerNotThere(operator, B1, body);
    expect(bookings.notThere.at(-1)).toEqual({ bookingId: B1, body, arrivedAt: null });
    await start();
    now = plus(700);
    await record([near('p1', 600, 50)]);
    await trips.customerNotThere(operator, B1, body);
    expect(bookings.notThere.at(-1)).toEqual({ bookingId: B1, body, arrivedAt: plus(700) });
    await trips.end({ bookingId: B1, from: 'on_the_way', to: 'cancelled' }, now);
    await trips.customerNotThere(operator, B1, body);
    expect(bookings.notThere.at(-1)!.arrivedAt).toBeNull();
  });

  it('the sweep flags a trip once when it passes its late time still On the way: the customer is told and an event is written', async () => {
    await start();
    realtime.sent.length = 0;
    now = plus(5399);
    expect(await trips.flagLate()).toBe(0);
    now = plus(5400);
    expect(await trips.flagLate()).toBe(1);
    expect(realtime.sent).toEqual([{ rooms: [rooms.booking(B1)], event: SocketEvent.TrackingRunningLate, payload: { bookingId: B1, lateAt: plus(5400).toISOString() } }]);
    expect(repo.lateEvents).toEqual([expect.objectContaining({ type: 'TripRunningLate', payload: { bookingId: B1, orgId: ORG, sessionId: (await session()).id, operatorMemberId: OP_MEMBER, lateAt: plus(5400).toISOString() } })]);
    expect(signals.lates).toEqual([(await session()).id]);
    expect(await trips.flagLate()).toBe(0);
    expect(realtime.sent).toHaveLength(1);
  });

  it('a technician who has arrived (waiting for the customer) is never running late', async () => {
    bookings.watchers.add(`${CUSTOMER}:${B1}`);
    const viewer = { user: { userId: CUSTOMER, kind: 'customer' as const, sessionId: 's' }, member: null };
    await start();
    now = plus(700);
    await record([near('p1', 600, 50)]);
    realtime.sent.length = 0;
    now = plus(6000);
    expect((await trips.view(viewer, B1)).runningLate).toBe(false);
    expect(await trips.flagLate()).toBe(0);
    expect(realtime.sent).toHaveLength(0);
    expect(repo.lateEvents).toHaveLength(0);
  });

  it('a trip whose booking already moved on (its end missed) is not flagged but closed, so it leaves the sweep', async () => {
    await start();
    bookings.statuses.set(B1, 'on_progress');
    now = plus(6000);
    expect(await trips.flagLate()).toBe(0);
    expect(realtime.sent.filter((m) => m.event === SocketEvent.TrackingRunningLate)).toHaveLength(0);
    expect(await session()).toMatchObject({ lateNotifiedAt: null, endedAt: plus(6000), endedAs: 'on_progress' });
    expect(await repo.dueLate(now)).toHaveLength(0);
  });

  it('a trip whose booking can no longer be found stays as it is', async () => {
    await start();
    bookings.statuses.delete(B1);
    now = plus(6000);
    expect(await trips.flagLate()).toBe(0);
    expect((await session()).endedAt).toBeNull();
  });
});
