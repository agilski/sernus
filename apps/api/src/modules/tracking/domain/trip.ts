import { TRACKING_GAP_SECONDS } from '@sernus/contracts';

export interface LatLng {
  lat: number;
  lng: number;
}

/** A location point as the phone took it. */
export interface Point extends LatLng {
  recordedAt: Date;
}

const EARTH_RADIUS_METERS = 6_371_000;
/** Roads are longer than the straight line; city traffic in Bekasi (owner decided 2026-12-18, until a maps provider). */
const ROAD_FACTOR = 1.4;
const CITY_KMH = 25;
/** This close to the pin counts as there. */
const ARRIVED_METERS = 100;
/** A point may be timed a little before the tap (the phone took it first) or ahead (clock drift). */
const BEFORE_START_MS = 5 * 60_000;
const AHEAD_MS = 2 * 60_000;

const rad = (deg: number) => (deg * Math.PI) / 180;

/** Great-circle (haversine) distance in metres. */
export const metersBetween = (a: LatLng, b: LatLng): number => {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(h)));
};

/**
 * A rough arrival from `from` (taken at `at`) to the booking's pin: the straight line × 1.4 at
 * 25 km/h; within 100 m it is there now. Whole metres.
 */
export const estimateArrival = (from: LatLng, to: LatLng, at: Date): { distanceMeters: number; etaAt: Date } => {
  const straight = metersBetween(from, to);
  const distanceMeters = Math.round(straight);
  if (straight <= ARRIVED_METERS) return { distanceMeters, etaAt: at };
  const hours = (straight * ROAD_FACTOR) / 1000 / CITY_KMH;
  return { distanceMeters, etaAt: new Date(at.getTime() + Math.round(hours * 3_600_000)) };
};

/** A point belongs to the trip when timed from 5 minutes before it started to 2 minutes past the server's now. */
export const timely = (point: Point, startedAt: Date, now: Date): boolean => {
  const t = point.recordedAt.getTime();
  return t >= startedAt.getTime() - BEFORE_START_MS && t <= now.getTime() + AHEAD_MS;
};

export const sortPoints = <P extends Point>(points: readonly P[]): P[] => [...points].sort((a, b) => a.recordedAt.getTime() - b.recordedAt.getTime());

/** The length of the path through the points, in their order. */
export const pathMeters = (points: readonly LatLng[]): number => points.slice(1).reduce((sum, point, i) => sum + metersBetween(points[i]!, point), 0);

/**
 * The longest stretch without a point (seconds, whole) when over 2 minutes, from the trip's last
 * point (`last`, null when none yet) through the new points that come after it; null otherwise.
 */
export const gapBefore = (last: Date | null, points: readonly Point[]): number | null => {
  const times = sortPoints(points)
    .map((p) => p.recordedAt.getTime())
    .filter((t) => last === null || t > last.getTime());
  let previous = last?.getTime() ?? times.shift();
  let longest = 0;
  for (const t of times) {
    longest = Math.max(longest, t - previous!);
    previous = t;
  }
  return longest > TRACKING_GAP_SECONDS * 1000 ? Math.floor(longest / 1000) : null;
};

/** The worst accuracy a point may report and still count as arrived (8.3). */
const ARRIVAL_ACCURACY_METERS = 100;

/**
 * Whether the points show the operator at the address (8.3): one within 100 m of the pin that
 * reports an accuracy of 100 m or better. When they got there is the server's time, not the
 * phone's, so a point can't be dated back.
 */
export const reachedIn = (points: readonly (Point & { accuracy: number | null })[], destination: LatLng): boolean =>
  points.some((p) => p.accuracy !== null && p.accuracy <= ARRIVAL_ACCURACY_METERS && metersBetween(p, destination) <= ARRIVED_METERS);
