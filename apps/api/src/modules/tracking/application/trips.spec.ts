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
  bookings.trip = { orgId: ORG, customerId: CUSTOMER, operatorMemberId: OP_MEMBER, destination: PIN };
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

