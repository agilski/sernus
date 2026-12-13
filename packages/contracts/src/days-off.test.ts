import { describe, expect, it } from 'vitest';
import { CreateDaysOffRequest, DaysOffQuery, DayOffRequest, MAX_DAYS_PER_REQUEST, TeamSchedule, TeamScheduleQuery } from './days-off.js';

const id = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';

describe('Days off (roadmap 5.3)', () => {
  it('a request holds 1–14 dates, sorted, each once; for yourself unless a member is named', () => {
    expect(CreateDaysOffRequest.parse({ dates: ['2026-12-23', '2026-12-21', '2026-12-23'] })).toEqual({ dates: ['2026-12-21', '2026-12-23'] });
    expect(CreateDaysOffRequest.parse({ memberId: id, dates: ['2026-12-21'] }).memberId).toBe(id);
    expect(CreateDaysOffRequest.safeParse({ dates: [] }).success).toBe(false);
    expect(CreateDaysOffRequest.safeParse({ dates: Array.from({ length: MAX_DAYS_PER_REQUEST + 1 }, (_, i) => `2027-01-${String(i + 1).padStart(2, '0')}`) }).success).toBe(false);
    expect(CreateDaysOffRequest.safeParse({ dates: ['21-12-2026'] }).success).toBe(false);
    expect(CreateDaysOffRequest.safeParse({ dates: ['2026-12-21'], status: 'approved' }).success).toBe(false);
  });

  it('lists by status and member', () => {
    expect(DaysOffQuery.parse({})).toEqual({});
    expect(DaysOffQuery.parse({ status: 'pending', memberId: id })).toEqual({ status: 'pending', memberId: id });
    expect(DaysOffQuery.safeParse({ status: 'maybe' }).success).toBe(false);
  });

  it('describes a request and a team day', () => {
    const request = {
      id,
      memberId: id,
      memberName: 'Sari',
      status: 'approved',
      days: [{ date: '2026-12-21', cancelled: false }],
      requestedBy: id,
      requestedByName: 'Sari',
      requestedAt: '2026-12-13T03:00:00.000Z',
      decidedBy: id,
      decidedByName: 'Budi',
      decidedAt: '2026-12-13T04:00:00.000Z',
      canDecide: false,
      canCancel: true,
    };
    expect(DayOffRequest.parse(request)).toEqual(request);
    expect(TeamScheduleQuery.safeParse({}).success).toBe(false);
    const day = {
      date: '2026-12-21',
      timeZone: 'Asia/Jakarta',
      hours: { opens: '08:00', closes: '17:00' },
      closed: false,
      closedReason: null,
      members: [{ memberId: id, name: null, role: 'owner', onLeave: true, jobs: [] }],
    };
    expect(TeamSchedule.parse(day)).toEqual(day);
  });
});
