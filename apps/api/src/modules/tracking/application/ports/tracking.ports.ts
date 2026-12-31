import type { BookingChange, BookingStatus, CustomerNotThereRequest } from '@sernus/contracts';
import type { DomainEvent } from '../../../../shared/domain/index.js';
import type { MemberContext } from '../../../../shared/application/access/provider-policy.js';
import type { AuthUser } from '../../../../shared/application/auth-user.js';
import type { LatLng, Point } from '../../domain/trip.js';

/** One trip: opened with On the way, ended when the booking leaves it. One open per booking. */
export interface TrackingSession {
  id: string;
  bookingId: string;
  orgId: string;
  customerId: string;
  operatorMemberId: string;
  operatorUserId: string;
  /** The booking's pin, copied at the start. */
  destination: LatLng;
  startedAt: Date;
  endedAt: Date | null;
  /** The status the booking moved to. */
  endedAs: BookingStatus | null;
  /** The phone time of the newest point stored, and when the server last got one. */
  lastPointAt: Date | null;
  lastReceivedAt: Date | null;
  /** The summary, once ended. */
  travelledMeters: number | null;
  pointCount: number | null;
  /** The booking's start, copied at the trip's start (8.3). */
  startsAt: Date;
  /** The first point within 100 m of the pin (phone time); null until then. */
  arrivedAt: Date | null;
  /** Running late from then on while still On the way; set at the start. */
  lateAt: Date;
  /** When the sweep flagged it late (once). */
  lateNotifiedAt: Date | null;
}

/** The trip passed its late time still On the way (8.3): for the provider's Needs action item (10.x). */
export type TripRunningLate = DomainEvent<'TripRunningLate', { bookingId: string; orgId: string; sessionId: string; operatorMemberId: string; lateAt: string }>;

export interface StoredPoint extends Point {
  clientPointId: string;
  accuracy: number | null;
}

/** Sessions and raw points (tracking schema). Writes join the caller's unit of work. */
export interface TrackingRepository {
  open(session: TrackingSession): Promise<void>;
  get(sessionId: string): Promise<TrackingSession | null>;
  /** The booking's latest session, open or ended. */
  sessionOf(bookingId: string): Promise<TrackingSession | null>;
  /** Stores points not stored yet (by session and client point id); how many were new. */
  addPoints(sessionId: string, points: readonly StoredPoint[], receivedAt: Date): Promise<number>;
  /** Moves the newest point time forward (never back) and sets when one was last received. */
  touch(sessionId: string, lastPointAt: Date, receivedAt: Date): Promise<void>;
  /** A session's points in phone-time order. */
  pointsOf(sessionId: string): Promise<StoredPoint[]>;
  lastPoint(sessionId: string): Promise<StoredPoint | null>;
  /** Ends an open session with its summary; false when it had already ended. */
  end(sessionId: string, at: Date, endedAs: BookingStatus, summary: { travelledMeters: number; pointCount: number }): Promise<boolean>;
  /** Deletes raw points recorded before `cutoff` (sessions and summaries stay); how many. */
  deletePointsBefore(cutoff: Date): Promise<number>;
  /** Open sessions with no point received since `cutoff` (nor started since). */
  silentSessions(cutoff: Date): Promise<number>;
  /** Sets when the operator arrived, keeping the earliest. */
  markArrived(sessionId: string, at: Date): Promise<void>;
  /** Open sessions past their late time, not flagged yet and not arrived. */
  dueLate(now: Date): Promise<TrackingSession[]>;
  /** Flags the session late and writes the event (one transaction); false when already flagged, ended or arrived. */
  markLate(sessionId: string, at: Date, event: TripRunningLate): Promise<boolean>;
  /** The business's trips that ended with the job starting (On progress), and how many were never flagged late. */
  arrivalsOf(orgId: string): Promise<{ trips: number; onTime: number }>;
}
export const TRACKING_REPOSITORY = Symbol('TrackingRepository');

/** The newest position of each trip (Redis): read by the screens, replaced only by a newer point. */
export interface LatestPositions {
  /** Keeps `point` if newer than the one kept; true when it was. */
  offer(bookingId: string, point: StoredPoint): Promise<boolean>;
  get(bookingId: string): Promise<StoredPoint | null>;
  clear(bookingId: string): Promise<void>;
}
export const LATEST_POSITIONS = Symbol('LatestPositions');

export interface TrackingClaims {
  sessionId: string;
  bookingId: string;
  userId: string;
}

/** Short-lived tokens that can only post points for one trip. */
export interface TrackingTokens {
  issue(claims: TrackingClaims): Promise<{ token: string; expiresAt: Date }>;
  /** Throws 401 for a token that is invalid, expired or not a tracking token. */
  verify(token: string): Promise<TrackingClaims>;
}
export const TRACKING_TOKENS = Symbol('TrackingTokens');

/** The booking as tracking needs it (booking's exported StartTripUseCase, BookingJobs and BookingLive). */
export interface TrackingBookings {
  startTrip(
    member: MemberContext,
    bookingId: string,
    version: number,
    open: (trip: { bookingId: string; orgId: string; customerId: string; operatorMemberId: string; operatorUserId: string; destination: LatLng; startsAt: Date }) => Promise<void>,
  ): Promise<BookingChange>;
  /** "Customer not there" (booking's exported CustomerNotThereUseCase), with when the operator arrived. */
  customerNotThere(member: MemberContext, bookingId: string, body: CustomerNotThereRequest, arrivedAt: Date | null): Promise<BookingChange>;
  statusOf(bookingId: string): Promise<BookingStatus | null>;
  /** The user's active membership in this team (providers' TeamRoster); null once they left it. */
  memberIdOf(orgId: string, userId: string): Promise<string | null>;
  /** The booking's customer, its business's Owner and Admins, or the member assigned to the job. */
  canWatch(viewer: { user: AuthUser; member: MemberContext | null }, bookingId: string): Promise<boolean>;
}
export const TRACKING_BOOKINGS = Symbol('TrackingBookings');

/** Gaps in a trip's points: a log line (ids only) and the gap counter. */
export interface TrackingSignals {
  gap(session: Pick<TrackingSession, 'id' | 'bookingId'>, seconds: number): void;
  /** A trip flagged running late: a log line (ids only) and the counter. */
  late(session: Pick<TrackingSession, 'id' | 'bookingId'>): void;
}
export const TRACKING_SIGNALS = Symbol('TrackingSignals');
