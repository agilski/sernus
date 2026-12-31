import { Inject, Injectable } from '@nestjs/common';
import {
  customerNotThereOpensAt,
  rooms,
  runningLateAt,
  SocketEvent,
  TRACKING_GAP_SECONDS,
  TRACKING_POINTS_KEEP_DAYS,
  type BookingChange,
  type BookingStatus,
  type CustomerNotThereRequest,
  type LocationPoint,
  type LocationUpdatedPayload,
  type PostLocationPointsRequest,
  type PostLocationPointsResult,
  type StartTripRequest,
  type StartTripResult,
  type TrackingRunningLatePayload,
  type TrackingStoppedPayload,
  type TrackingToken,
  type TrackingView,
} from '@sernus/contracts';
import type { MemberContext } from '../../../shared/application/access/provider-policy.js';
import type { AuthUser } from '../../../shared/application/auth-user.js';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { REALTIME, type Realtime } from '../../../shared/application/realtime.port.js';
import { UNIT_OF_WORK, type UnitOfWork } from '../../../shared/application/unit-of-work.js';
import { ForbiddenError, NotFoundError, RuleViolationError } from '../../../shared/domain/errors.js';
import { newId } from '../../../shared/domain/index.js';
import { estimateArrival, reachedIn, gapBefore, pathMeters, sortPoints, timely } from '../domain/trip.js';
import {
  LATEST_POSITIONS,
  TRACKING_BOOKINGS,
  TRACKING_REPOSITORY,
  TRACKING_SIGNALS,
  TRACKING_TOKENS,
  type LatestPositions,
  type StoredPoint,
  type TrackingBookings,
  type TrackingClaims,
  type TrackingRepository,
  type TrackingSession,
  type TrackingSignals,
  type TrackingTokens,
} from './ports/tracking.ports.js';

const DAY = 86_400_000;

const stored = (p: LocationPoint): StoredPoint => ({ clientPointId: p.clientPointId, lat: p.lat, lng: p.lng, accuracy: p.accuracy ?? null, recordedAt: new Date(p.recordedAt) });

const ended = () => new RuleViolationError('TRACKING_ENDED', 'This trip has ended: stop sending locations');

/** BookingStatusChanged as tracking reads it. */
export interface StatusChange {
  bookingId: string;
  from: BookingStatus | null;
  to: BookingStatus;
}

/**
 * Live location during On the way (roadmap 8.1). Start moves the booking and opens the trip in one
 * transaction (with the first point, so the customer's map has a marker at once), then gives the
 * app a token that can only post points for this trip. Points are stored once each (by the app's
 * id); the newest goes to Redis and to `booking:{id}` with a straight-line ETA. When the booking
 * leaves On the way, points are refused, the trip closes with its distance and the app is told to stop.
 */
@Injectable()
export class Trips {
  constructor(
    @Inject(TRACKING_REPOSITORY) private readonly repo: TrackingRepository,
    @Inject(LATEST_POSITIONS) private readonly latest: LatestPositions,
    @Inject(TRACKING_TOKENS) private readonly tokens: TrackingTokens,
    @Inject(TRACKING_BOOKINGS) private readonly bookings: TrackingBookings,
    @Inject(TRACKING_SIGNALS) private readonly signals: TrackingSignals,
    @Inject(REALTIME) private readonly realtime: Realtime,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async start(member: MemberContext, bookingId: string, body: StartTripRequest): Promise<StartTripResult> {
    const now = this.clock.now();
    const first = stored(body.point);
    if (!timely(first, now, now)) throw new RuleViolationError('INVALID_POINT', 'The first location point must be from the last few minutes');
    let session: TrackingSession | undefined;
    const booking = await this.uow.run(() =>
      this.bookings.startTrip(member, bookingId, body.version, async (trip) => {
        const { etaAt } = estimateArrival(first, trip.destination, first.recordedAt);
        session = {
          id: newId(),
          ...trip,
          startedAt: now,
          endedAt: null,
          endedAs: null,
          lastPointAt: first.recordedAt,
          lastReceivedAt: now,
          travelledMeters: null,
          pointCount: null,
          // Arrived by the server's clock, never the phone's (a point can't be dated back).
          arrivedAt: reachedIn([first], trip.destination) ? now : null,
          lateAt: runningLateAt(etaAt, trip.startsAt),
          lateNotifiedAt: null,
        };
        await this.repo.open(session);
        await this.repo.addPoints(session.id, [first], now);
      }),
    );
    const opened = session!;
    if (await this.latest.offer(bookingId, first)) this.send(opened, first);
    return { booking, tracking: await this.token(opened) };
  }

  async renewToken(member: MemberContext, bookingId: string): Promise<TrackingToken> {
    const session = await this.repo.sessionOf(bookingId);
    if (!session || session.orgId !== member.orgId || !(await this.isOnTrip(session, member.userId))) throw new NotFoundError('No trip for this booking');
    if (session.endedAt || (await this.bookings.statusOf(bookingId)) !== 'on_the_way') throw ended();
    return this.token(session);
  }

  async record(claims: TrackingClaims, bookingId: string, body: PostLocationPointsRequest): Promise<PostLocationPointsResult> {
    if (claims.bookingId !== bookingId) throw new ForbiddenError('This token is for another trip');
    const session = await this.repo.get(claims.sessionId);
    if (!session || session.bookingId !== bookingId) throw new NotFoundError('No such trip');
    // Re-checked on every batch: a token outlives nothing but the holder's place on this trip.
    if (!(await this.isOnTrip(session, claims.userId))) throw new ForbiddenError('No longer on this trip');
    if (session.endedAt || (await this.bookings.statusOf(bookingId)) !== 'on_the_way') throw ended();
    const now = this.clock.now();
    const unique = [...new Map(body.points.map((p) => [p.clientPointId, stored(p)])).values()];
    const kept = unique.filter((p) => timely(p, session.startedAt, now));
    const rejected = unique.length - kept.length;
    if (kept.length === 0) return { accepted: 0, duplicates: body.points.length - unique.length, rejected };
    const accepted = await this.repo.addPoints(session.id, kept, now);
    const gap = gapBefore(session.lastPointAt, kept);
    if (gap !== null) this.signals.gap(session, gap);
    const newest = sortPoints(kept).at(-1)!;
    await this.repo.touch(session.id, newest.recordedAt, now);
    if (!session.arrivedAt && reachedIn(kept, session.destination)) await this.repo.markArrived(session.id, now);
    if (await this.latest.offer(bookingId, newest)) this.send(session, newest);
    return { accepted, duplicates: body.points.length - rejected - accepted, rejected };
  }

  /** The booking left On the way ('tracking.end-trip'): close the trip and tell the app to stop. Safe to run again. */
  async end(change: StatusChange, at: Date): Promise<void> {
    if (change.from !== 'on_the_way') return;
    const session = await this.repo.sessionOf(change.bookingId);
    if (!session) return;
    if (!session.endedAt) {
      const points = await this.repo.pointsOf(session.id);
      await this.repo.end(session.id, at, change.to, { travelledMeters: Math.round(pathMeters(points)), pointCount: points.length });
    }
    await this.latest.clear(change.bookingId);
    const stop: TrackingStoppedPayload = { bookingId: change.bookingId, status: change.to };
    this.realtime.emit([rooms.booking(change.bookingId), rooms.user(session.operatorUserId)], SocketEvent.TrackingStopped, stop);
  }

  /** The trip for the booking's customer, its business's Owner and Admins, or the operator. */
  async view(viewer: { user: AuthUser; member: MemberContext | null }, bookingId: string): Promise<TrackingView> {
    if (!(await this.bookings.canWatch(viewer, bookingId))) throw new NotFoundError('No such booking');
    const session = await this.repo.sessionOf(bookingId);
    if (!session) throw new NotFoundError('No trip for this booking yet');
    const active = session.endedAt === null;
    const last = (active ? await this.latest.get(bookingId) : null) ?? (await this.repo.lastPoint(session.id));
    const eta = active && last ? estimateArrival(last, session.destination, last.recordedAt) : null;
    const now = this.clock.now();
    return {
      bookingId,
      status: active ? 'active' : 'ended',
      startedAt: session.startedAt.toISOString(),
      endedAt: session.endedAt?.toISOString() ?? null,
      lastPoint: last ? { lat: last.lat, lng: last.lng, accuracy: last.accuracy, recordedAt: last.recordedAt.toISOString() } : null,
      distanceMeters: eta?.distanceMeters ?? null,
      etaAt: eta?.etaAt.toISOString() ?? null,
      stale: active && now.getTime() - (session.lastReceivedAt ?? session.startedAt).getTime() > TRACKING_GAP_SECONDS * 1000,
      travelledMeters: session.travelledMeters,
      arrivedAt: session.arrivedAt?.toISOString() ?? null,
      customerNotThereFrom: session.arrivedAt ? customerNotThereOpensAt(session.arrivedAt, session.startsAt).toISOString() : null,
      lateAt: session.lateAt.toISOString(),
      runningLate: active && session.arrivedAt === null && now >= session.lateAt,
    };
  }

  /**
   * "Customer not there" (8.3): the booking decides (the member on the job, 30 minutes after the
   * later of arriving and the start, with a photo); tracking gives it when they arrived, from the open trip.
   */
  async customerNotThere(member: MemberContext, bookingId: string, body: CustomerNotThereRequest): Promise<BookingChange> {
    const session = await this.repo.sessionOf(bookingId);
    const arrivedAt = session && !session.endedAt && session.orgId === member.orgId ? session.arrivedAt : null;
    return this.bookings.customerNotThere(member, bookingId, body, arrivedAt);
  }

  /**
   * The Running late sweep (housekeeping, every minute): each open trip past its late time, once,
   * if its booking is still On the way and the operator hasn't arrived (waiting at the door isn't late). The customer's screen is told; the event is for the
   * provider's Needs action item (10.x). A trip whose booking already left On the way (its end-trip reaction failed)
   * is closed here instead, so it can't fill the batch. How many were flagged.
   */
  async flagLate(): Promise<number> {
    const now = this.clock.now();
    let flagged = 0;
    for (const s of await this.repo.dueLate(now)) {
      if (s.arrivedAt) continue;
      const status = await this.bookings.statusOf(s.bookingId);
      if (status !== 'on_the_way') {
        // The booking moved on but its end-trip reaction never ran: close the trip now, so it leaves this batch for good.
        if (status) await this.end({ bookingId: s.bookingId, from: 'on_the_way', to: status }, now);
        continue;
      }
      const lateAt = s.lateAt.toISOString();
      const event = { type: 'TripRunningLate' as const, occurredAt: now, payload: { bookingId: s.bookingId, orgId: s.orgId, sessionId: s.id, operatorMemberId: s.operatorMemberId, lateAt } };
      if (!(await this.repo.markLate(s.id, now, event))) continue;
      flagged += 1;
      this.signals.late(s);
      const payload: TrackingRunningLatePayload = { bookingId: s.bookingId, lateAt };
      this.realtime.emit([rooms.booking(s.bookingId)], SocketEvent.TrackingRunningLate, payload);
    }
    return flagged;
  }

  /** Housekeeping: raw points go after 30 days; the trips' summaries stay. */
  deleteOldPoints(): Promise<number> {
    return this.repo.deletePointsBefore(new Date(this.clock.now().getTime() - TRACKING_POINTS_KEEP_DAYS * DAY));
  }

  /** Trips On the way with no point for 2 minutes (the tracking-gap metric). */
  /** The profile's On-time rate: trips that reached the job, and those never flagged Running late. */
  arrivalsOf(orgId: string): Promise<{ trips: number; onTime: number }> {
    return this.repo.arrivalsOf(orgId);
  }

  silentTrips(): Promise<number> {
    return this.repo.silentSessions(new Date(this.clock.now().getTime() - TRACKING_GAP_SECONDS * 1000));
  }

  /** The user is the trip's operator and still that active member of the team. */
  private async isOnTrip(session: TrackingSession, userId: string): Promise<boolean> {
    return session.operatorUserId === userId && (await this.bookings.memberIdOf(session.orgId, userId)) === session.operatorMemberId;
  }

  private send(session: TrackingSession, point: StoredPoint) {
    const { distanceMeters, etaAt } = estimateArrival(point, session.destination, point.recordedAt);
    const payload: LocationUpdatedPayload = {
      bookingId: session.bookingId,
      lat: point.lat,
      lng: point.lng,
      accuracy: point.accuracy,
      recordedAt: point.recordedAt.toISOString(),
      distanceMeters,
      etaAt: etaAt.toISOString(),
    };
    this.realtime.emit([rooms.booking(session.bookingId)], SocketEvent.LocationUpdated, payload);
  }

  private async token(session: TrackingSession): Promise<TrackingToken> {
    const { token, expiresAt } = await this.tokens.issue({ sessionId: session.id, bookingId: session.bookingId, userId: session.operatorUserId });
    return { sessionId: session.id, token, expiresAt: expiresAt.toISOString() };
  }
}
