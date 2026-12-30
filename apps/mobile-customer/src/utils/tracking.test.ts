import type { LocationUpdatedPayload, TrackingView } from '@sernus/contracts';

import { applyLocation, distanceParts, mapFrame } from './tracking';

const BOOKING = '0190a000-0000-7000-8000-0000000000d1';

const view = (changes: Partial<TrackingView> = {}): TrackingView => ({
  bookingId: BOOKING,
  status: 'active',
  startedAt: '2026-11-14T03:00:00.000Z',
  endedAt: null,
  lastPoint: { lat: -6.25, lng: 106.98, accuracy: 10, recordedAt: '2026-11-14T03:05:00.000Z' },
  distanceMeters: 3_000,
  etaAt: '2026-11-14T03:25:00.000Z',
  stale: true,
  travelledMeters: null,
  arrivedAt: null,
  customerNotThereFrom: null,
  lateAt: '2026-11-14T04:00:00.000Z',
  runningLate: false,
  ...changes,
});

const point: LocationUpdatedPayload = {
  bookingId: BOOKING,
  lat: -6.245,
  lng: 106.985,
  accuracy: 8,
  recordedAt: '2026-11-14T03:06:00.000Z',
  distanceMeters: 2_400,
  etaAt: '2026-11-14T03:20:00.000Z',
};

describe('applyLocation: a live point onto the trip the screen holds', () => {
  it('moves the point, distance and ETA, and it is no longer stale', () => {
    expect(applyLocation(view(), point)).toEqual(
      view({ lastPoint: { lat: -6.245, lng: 106.985, accuracy: 8, recordedAt: '2026-11-14T03:06:00.000Z' }, distanceMeters: 2_400, etaAt: '2026-11-14T03:20:00.000Z', stale: false }),
    );
  });

  it('keeps a newer point than the one that arrived late', () => {
    const newer = view({ lastPoint: { lat: 1, lng: 2, accuracy: null, recordedAt: '2026-11-14T03:07:00.000Z' } });
    expect(applyLocation(newer, point)).toBe(newer);
  });

  it('leaves nothing alone when the trip isn’t loaded or has ended', () => {
    expect(applyLocation(undefined, point)).toBeUndefined();
    const ended = view({ status: 'ended' });
    expect(applyLocation(ended, point)).toBe(ended);
  });
});

describe('mapFrame: both pins on screen', () => {
  it('centres between them and zooms out as they spread', () => {
    const near = mapFrame({ lat: -6.24, lng: 106.98 }, { lat: -6.242, lng: 106.982 });
    const far = mapFrame({ lat: -6.2, lng: 106.9 }, { lat: -6.3, lng: 107.0 });
    expect(near.coordinates.latitude).toBeCloseTo(-6.241);
    expect(near.coordinates.longitude).toBeCloseTo(106.981);
    expect(far.zoom).toBeLessThan(near.zoom);
  });

  it('stays between street level and city level', () => {
    expect(mapFrame({ lat: -6.24, lng: 106.98 }, { lat: -6.24, lng: 106.98 }).zoom).toBe(16);
    expect(mapFrame({ lat: -5, lng: 105 }, { lat: -7, lng: 108 }).zoom).toBe(10);
  });
});

describe('distanceParts: metres under 1 km, then km with one decimal', () => {
  it('rounds to what people say', () => {
    expect(distanceParts(820)).toEqual({ unit: 'm', value: 820 });
    expect(distanceParts(2_440)).toEqual({ unit: 'km', value: 2.4 });
    expect(distanceParts(999)).toEqual({ unit: 'm', value: 999 });
    expect(distanceParts(1_000)).toEqual({ unit: 'km', value: 1 });
  });
});
