import { describe, expect, it } from 'vitest';
import { AvailabilityQuery, BOOKING_HORIZON_DAYS, BOOKING_LEAD_MINUTES, JobCandidate, MemberConflict, ProviderAvailability, SLOT_MINUTES, TIME_OF_DAY_MINUTES, TRAVEL_GAP_MINUTES } from './scheduling.js';

describe('Availability rules (roadmap 5.1)', () => {
  it('hourly slots, booked at least 2 hours ahead and at most 30 days ahead', () => {
    expect([SLOT_MINUTES, BOOKING_LEAD_MINUTES, BOOKING_HORIZON_DAYS]).toEqual([60, 120, 30]);
  });

  it('splits the day: morning before 12:00, afternoon 12:00–17:00, evening after', () => {
    expect(TIME_OF_DAY_MINUTES).toEqual({ morning: [0, 720], afternoon: [720, 1020], evening: [1020, 1440] });
  });
});

describe('Availability query', () => {
  it('defaults to today for 7 days', () => {
    expect(AvailabilityQuery.parse({})).toEqual({ days: 7, hours: 1 });
  });

  it('takes a start date and 1 to 30 days', () => {
    expect(AvailabilityQuery.parse({ from: '2026-12-14', days: '30' })).toEqual({ from: '2026-12-14', days: 30, hours: 1 });
    expect(AvailabilityQuery.safeParse({ days: '31' }).success).toBe(false);
    expect(AvailabilityQuery.safeParse({ from: '14/12/2026' }).success).toBe(false);
  });

  it('a booking of 1 to 24 hours (quantity × hours)', () => {
    expect(AvailabilityQuery.parse({ hours: '3' }).hours).toBe(3);
    expect(AvailabilityQuery.safeParse({ hours: '0' }).success).toBe(false);
    expect(AvailabilityQuery.safeParse({ hours: '25' }).success).toBe(false);
    expect(AvailabilityQuery.safeParse({ hours: '1.5' }).success).toBe(false);
  });
});

describe('Provider availability', () => {
  it('parses open, closed and off days', () => {
    const value = {
      timeZone: 'Asia/Jakarta',
      days: [
        { date: '2026-12-14', hours: { opens: '08:00', closes: '17:00' }, closed: false, closedReason: null, slots: [{ start: '2026-12-14T01:00:00.000Z', time: '08:00' }] },
        { date: '2026-12-25', hours: null, closed: true, closedReason: 'Christmas', slots: [] },
        { date: '2026-12-20', hours: null, closed: false, closedReason: null, slots: [] },
      ],
    };
    expect(ProviderAvailability.parse(value)).toEqual(value);
  });
});

describe('Member availability (5.2)', () => {
  it('names the reasons a member is greyed out, most important first', () => {
    expect(MemberConflict.options).toEqual(['on_leave', 'all_day_job', 'overlap', 'travel_gap']);
    expect(TRAVEL_GAP_MINUTES).toBe(60);
    expect(JobCandidate.safeParse({ memberId: 'm1', available: false, conflicts: ['overlap'], otherJobsThatDay: 1 }).success).toBe(true);
    expect(JobCandidate.safeParse({ memberId: 'm1', available: false, conflicts: ['busy'], otherJobsThatDay: 1 }).success).toBe(false);
  });
});

