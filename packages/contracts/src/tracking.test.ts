import { describe, expect, it } from 'vitest';
import { LocationUpdatedPayload, SocketEvent, TrackingStoppedPayload } from './socket-events.js';
import {
  PostLocationPointsRequest,
  StartTripRequest,
  StartTripResult,
  TRACKING_GAP_SECONDS,
  TRACKING_POINTS_KEEP_DAYS,
  TrackingView,
  tripOpensAt,
} from './tracking.js';

const ID = '0190a000-0000-7000-8000-0000000000b1';
const AT = '2026-12-14T03:00:00.000Z';
const point = { clientPointId: 'p-1', lat: -6.24, lng: 106.99, accuracy: 12, recordedAt: AT };

describe('tracking', () => {
  it('the trip opens 2 hours before the start', () => {
    expect(tripOpensAt(new Date('2026-12-14T10:00:00.000Z')).toISOString()).toBe('2026-12-14T08:00:00.000Z');
  });

  it('a gap is 2 minutes without a point; raw points are kept 30 days', () => {
    expect(TRACKING_GAP_SECONDS).toBe(120);
    expect(TRACKING_POINTS_KEEP_DAYS).toBe(30);
  });

  it('starting the trip sends the version seen and a first location point', () => {
    expect(StartTripRequest.parse({ version: 2, point })).toEqual({ version: 2, point });
    expect(() => StartTripRequest.parse({ version: 2 })).toThrow();
    expect(() => StartTripRequest.parse({ version: 2, point: { ...point, lat: 91 } })).toThrow();
  });

  it('the start answers with the booking change and a tracking token', () => {
    const result = { booking: { id: ID, status: 'on_the_way', version: 3, operatorMemberId: ID }, tracking: { sessionId: ID, token: 't', expiresAt: AT } };
    expect(StartTripResult.parse(result)).toEqual(result);
  });

  it('points come in batches of 1 to 200 with an id each', () => {
    expect(PostLocationPointsRequest.parse({ points: [point] }).points).toHaveLength(1);
    expect(() => PostLocationPointsRequest.parse({ points: [] })).toThrow();
    expect(() => PostLocationPointsRequest.parse({ points: Array.from({ length: 201 }, (_, i) => ({ ...point, clientPointId: `p-${i}` })) })).toThrow();
    expect(() => PostLocationPointsRequest.parse({ points: [{ ...point, clientPointId: 'x'.repeat(101) }] })).toThrow();
  });

  it('the view has the last point, distance and ETA, or none yet', () => {
    const view = {
      bookingId: ID,
      status: 'active',
      startedAt: AT,
      endedAt: null,
      lastPoint: { lat: -6.24, lng: 106.99, accuracy: null, recordedAt: AT },
      distanceMeters: 1200,
      etaAt: AT,
      stale: false,
      travelledMeters: null,
      arrivedAt: null,
      customerNotThereFrom: null,
      lateAt: AT,
      runningLate: false,
    };
    expect(TrackingView.parse(view)).toEqual(view);
    expect(TrackingView.parse({ ...view, lastPoint: null, distanceMeters: null, etaAt: null }).lastPoint).toBeNull();
  });

  it('sockets carry the new position with its ETA, and a stop signal with the new status', () => {
    expect(SocketEvent.LocationUpdated).toBe('tracking.location_updated');
    expect(LocationUpdatedPayload.parse({ bookingId: ID, lat: 1, lng: 2, accuracy: null, recordedAt: AT, distanceMeters: 10, etaAt: AT })).toMatchObject({ distanceMeters: 10 });
    expect(TrackingStoppedPayload.parse({ bookingId: ID, status: 'on_progress' })).toEqual({ bookingId: ID, status: 'on_progress' });
  });
});
