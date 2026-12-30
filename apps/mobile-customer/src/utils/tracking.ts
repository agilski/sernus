import type { LocationUpdatedPayload, TrackingView } from '@sernus/contracts';

/** Display rules for the On the way live location card (roadmap 15.5). */

/**
 * A `tracking.location_updated` point onto the trip the screen holds: the newest point, distance
 * and ETA, no longer stale. A point older than the one shown (late delivery) and an ended trip are left alone.
 */
export function applyLocation(view: TrackingView | undefined, p: LocationUpdatedPayload): TrackingView | undefined {
  if (!view || view.status === 'ended') return view;
  if (view.lastPoint && Date.parse(view.lastPoint.recordedAt) > Date.parse(p.recordedAt)) return view;
  return {
    ...view,
    lastPoint: { lat: p.lat, lng: p.lng, accuracy: p.accuracy, recordedAt: p.recordedAt },
    distanceMeters: p.distanceMeters,
    etaAt: p.etaAt,
    stale: false,
  };
}

const ZOOM_NEAR = 16;
const ZOOM_FAR = 10;

/** Where the map looks so both the technician and the booking's pin show: their midpoint, zoomed to their spread. */
export function mapFrame(a: { lat: number; lng: number }, b: { lat: number; lng: number }): { coordinates: { latitude: number; longitude: number }; zoom: number } {
  const span = Math.max(Math.abs(a.lat - b.lat), Math.abs(a.lng - b.lng));
  // Each zoom level halves the degrees on screen; about 0.7° across at zoom 9 on a phone, with room around the pins.
  const zoom = span === 0 ? ZOOM_NEAR : Math.floor(Math.log2(0.7 / span) + 8);
  return {
    coordinates: { latitude: (a.lat + b.lat) / 2, longitude: (a.lng + b.lng) / 2 },
    zoom: Math.min(ZOOM_NEAR, Math.max(ZOOM_FAR, zoom)),
  };
}

/** "820 m" under 1 km, then "2.4 km". */
export function distanceParts(meters: number): { unit: 'm' | 'km'; value: number } {
  return meters < 1_000 ? { unit: 'm', value: Math.round(meters) } : { unit: 'km', value: Math.round(meters / 100) / 10 };
}
