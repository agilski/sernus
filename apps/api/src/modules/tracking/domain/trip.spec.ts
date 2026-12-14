import { describe, expect, it } from 'vitest';
import { reachedIn, estimateArrival, gapBefore, metersBetween, pathMeters, sortPoints, timely, type Point } from './trip.js';

const at = (iso: string) => new Date(iso);
const p = (lat: number, lng: number, recordedAt: string): Point => ({ lat, lng, recordedAt: at(recordedAt) });

describe('metersBetween', () => {
  it('is the great-circle distance: about 111.2 km per degree of latitude, 0 for the same place', () => {
    expect(Math.round(metersBetween({ lat: 0, lng: 0 }, { lat: 1, lng: 0 }) / 100)).toBe(1112);
    expect(metersBetween({ lat: -6.24, lng: 106.99 }, { lat: -6.24, lng: 106.99 })).toBe(0);
  });

  it('Bekasi to central Jakarta is about 20 km', () => {
    const km = metersBetween({ lat: -6.2383, lng: 106.9756 }, { lat: -6.1754, lng: 106.8272 }) / 1000;
    expect(km).toBeGreaterThan(17);
    expect(km).toBeLessThan(18);
  });
});

describe('estimateArrival (straight line × 1.4 at 25 km/h)', () => {
  const from = { lat: -6.2383, lng: 106.9756 };
  it('gives whole metres to the pin and an arrival time from the point’s time', () => {
    const to = { lat: -6.2383 + 0.045, lng: 106.9756 }; // ≈ 5 km north
    const { distanceMeters, etaAt } = estimateArrival(from, to, at('2026-12-20T02:00:00Z'));
    expect(distanceMeters).toBeGreaterThan(4_990);
    expect(distanceMeters).toBeLessThan(5_010);
    // 5 km × 1.4 = 7 km at 25 km/h ≈ 16.8 minutes
    const minutes = (etaAt.getTime() - at('2026-12-20T02:00:00Z').getTime()) / 60_000;
    expect(minutes).toBeGreaterThan(16.7);
    expect(minutes).toBeLessThan(16.9);
    expect(Number.isInteger(distanceMeters)).toBe(true);
  });

  it('within 100 m it is there now', () => {
    const near = { lat: from.lat + 0.0008, lng: from.lng }; // ≈ 89 m
    expect(estimateArrival(from, near, at('2026-12-20T02:00:00Z')).etaAt.toISOString()).toBe('2026-12-20T02:00:00.000Z');
    const beyond = { lat: from.lat + 0.001, lng: from.lng }; // ≈ 111 m
    expect(estimateArrival(from, beyond, at('2026-12-20T02:00:00Z')).etaAt.getTime()).toBeGreaterThan(at('2026-12-20T02:00:00Z').getTime());
  });
});

describe('timely (points the trip keeps)', () => {
  const startedAt = at('2026-12-20T02:00:00Z');
  const now = at('2026-12-20T02:30:00Z');
  it('keeps points from 5 minutes before the start to 2 minutes ahead of the server clock', () => {
    expect(timely(p(0, 0, '2026-12-20T01:55:00Z'), startedAt, now)).toBe(true);
    expect(timely(p(0, 0, '2026-12-20T01:54:59.999Z'), startedAt, now)).toBe(false);
    expect(timely(p(0, 0, '2026-12-20T02:32:00Z'), startedAt, now)).toBe(true);
    expect(timely(p(0, 0, '2026-12-20T02:32:00.001Z'), startedAt, now)).toBe(false);
  });
});

describe('sortPoints and pathMeters', () => {
  it('orders by the phone’s time and adds up the legs', () => {
    const points = sortPoints([p(0.002, 0, '2026-12-20T02:02:00Z'), p(0, 0, '2026-12-20T02:00:00Z'), p(0.001, 0, '2026-12-20T02:01:00Z')]);
    expect(points.map((x) => x.lat)).toEqual([0, 0.001, 0.002]);
    expect(Math.round(pathMeters(points))).toBe(222);
    expect(pathMeters([])).toBe(0);
    expect(pathMeters(points.slice(0, 1))).toBe(0);
  });
});

describe('gapBefore', () => {
  it('the longest wait without a point, in seconds, when over 2 minutes; null otherwise', () => {
    const last = at('2026-12-20T02:00:00Z');
    expect(gapBefore(last, [p(0, 0, '2026-12-20T02:02:00Z')])).toBeNull();
    expect(gapBefore(last, [p(0, 0, '2026-12-20T02:02:00.001Z')])).toBe(120);
    expect(gapBefore(last, [p(0, 0, '2026-12-20T02:01:00Z'), p(0, 0, '2026-12-20T02:06:00Z'), p(0, 0, '2026-12-20T02:07:00Z')])).toBe(300);
  });

  it('without an earlier point only the new ones count; points older than the last one are no gap', () => {
    expect(gapBefore(null, [p(0, 0, '2026-12-20T02:00:00Z'), p(0, 0, '2026-12-20T02:04:00Z')])).toBe(240);
    expect(gapBefore(at('2026-12-20T02:10:00Z'), [p(0, 0, '2026-12-20T02:00:00Z')])).toBeNull();
  });
});

describe('reachedIn (8.3: a precise point within 100 m of the pin)', () => {
  const pin = { lat: -6.2383, lng: 106.9756 };
  const north = (m: number, accuracy: number | null) => ({ lat: pin.lat + m / 111_200, lng: pin.lng, accuracy, recordedAt: new Date(0) });

  it('a point within 100 m with an accuracy of 100 m or better counts', () => {
    expect(reachedIn([north(500, 10), north(99, 100)], pin)).toBe(true);
  });

  it('too far, too vague or with no accuracy does not', () => {
    expect(reachedIn([north(101, 5)], pin)).toBe(false);
    expect(reachedIn([north(20, 101)], pin)).toBe(false);
    expect(reachedIn([north(20, null)], pin)).toBe(false);
    expect(reachedIn([], pin)).toBe(false);
  });
});
