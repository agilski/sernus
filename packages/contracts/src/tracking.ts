import { z } from 'zod';
import { BookingChange } from './booking.js';
import { Id, UtcTimestamp } from './common.js';

/** The assigned member may tap On the way from this long before the start (owner decided 2026-12-18). */
export const TRIP_START_BEFORE_MINUTES = 120;
export const tripOpensAt = (startsAt: Date): Date => new Date(startsAt.getTime() - TRIP_START_BEFORE_MINUTES * 60_000);

/** No point for this long is a gap: logged, counted, and the customer's map shows "Location unavailable". */
export const TRACKING_GAP_SECONDS = 120;
/** Raw points are deleted after this; the session's summary (start, end, distance) stays. */
export const TRACKING_POINTS_KEEP_DAYS = 30;

/** Running late (8.3): still On the way 30 minutes after the later of the ETA at the trip's start and the booking's start. */
export const RUNNING_LATE_AFTER_MINUTES = 30;
export const runningLateAt = (firstEtaAt: Date, startsAt: Date): Date => new Date(Math.max(firstEtaAt.getTime(), startsAt.getTime()) + RUNNING_LATE_AFTER_MINUTES * 60_000);

export const LocationPoint = z.object({
  /** Made by the app; a point sent again with the same id is stored once. */
  clientPointId: z.string().min(1).max(100),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  /** Metres, as the phone reports it. */
  accuracy: z.number().nonnegative().optional(),
  /** When the phone took it (device clock). */
  recordedAt: UtcTimestamp,
});
export type LocationPoint = z.infer<typeof LocationPoint>;

/** Booked → On the way by the assigned member: the version the screen showed and a first location point. */
export const StartTripRequest = z.object({
  version: z.number().int().nonnegative(),
  point: LocationPoint,
});
export type StartTripRequest = z.infer<typeof StartTripRequest>;

/**
 * A token that can only post points for this booking's trip (`Authorization: Bearer` on
 * `POST /tracking/{bookingId}/points`), so the app's location service needs no login refresh.
 * Ask for a new one before `expiresAt` while still On the way.
 */
export const TrackingToken = z.object({
  sessionId: Id,
  token: z.string(),
  expiresAt: UtcTimestamp,
});
export type TrackingToken = z.infer<typeof TrackingToken>;

export const StartTripResult = z.object({
  booking: BookingChange,
  tracking: TrackingToken,
});
export type StartTripResult = z.infer<typeof StartTripResult>;

/** POST /tracking/:bookingId/points — batched, idempotent on clientPointId. */
export const PostLocationPointsRequest = z.object({
  points: z.array(LocationPoint).min(1).max(200),
});
export type PostLocationPointsRequest = z.infer<typeof PostLocationPointsRequest>;

/** `rejected`: points timed before the trip or ahead of the server's clock (not stored; don't resend). */
export const PostLocationPointsResult = z.object({
  accepted: z.number().int(),
  duplicates: z.number().int(),
  rejected: z.number().int(),
});
export type PostLocationPointsResult = z.infer<typeof PostLocationPointsResult>;

export const TrackedPoint = z.object({
  lat: z.number(),
  lng: z.number(),
  accuracy: z.number().nullable(),
  recordedAt: UtcTimestamp,
});
export type TrackedPoint = z.infer<typeof TrackedPoint>;

/**
 * A booking's trip, for the customer's On the way screen and the provider's: the last point,
 * straight-line distance to the booking's pin and a rough ETA. `stale` when no point came for
 * `TRACKING_GAP_SECONDS` ("Location unavailable" with the last point). Once ended, the summary.
 */
export const TrackingView = z.object({
  bookingId: Id,
  status: z.enum(['active', 'ended']),
  startedAt: UtcTimestamp,
  endedAt: UtcTimestamp.nullable(),
  lastPoint: TrackedPoint.nullable(),
  distanceMeters: z.number().int().nullable(),
  etaAt: UtcTimestamp.nullable(),
  stale: z.boolean(),
  /** The distance travelled, once the trip ended. */
  travelledMeters: z.number().int().nullable(),
  /** The first point within 100 m of the pin; null until then. */
  arrivedAt: UtcTimestamp.nullable(),
  /** When the operator may tap "Customer not there" (null until arrived). */
  customerNotThereFrom: UtcTimestamp.nullable(),
  /** When the trip counts as running late, and whether it is now (On the way past that time). */
  lateAt: UtcTimestamp,
  runningLate: z.boolean(),
});
export type TrackingView = z.infer<typeof TrackingView>;
