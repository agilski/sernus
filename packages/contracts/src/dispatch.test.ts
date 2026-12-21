import { describe, expect, it } from 'vitest';
import { AssignOperatorRequest, AssignPicRequest, DispatchErrorCode, OperatorCandidate, OperatorCandidatesQuery } from './dispatch.js';

const memberId = '0190a000-0000-7000-8000-000000000001';

describe('Dispatch (roadmap 6.4)', () => {
  it('reassigning sends the booking version and the new operator', () => {
    expect(AssignOperatorRequest.parse({ version: 2, memberId })).toEqual({ version: 2, memberId });
    expect(AssignOperatorRequest.safeParse({ memberId }).success).toBe(false);
    expect(AssignOperatorRequest.safeParse({ version: 2, memberId: 'nope' }).success).toBe(false);
  });

  it('a picker row: the member, their name and role, why they can’t take it, the busy warning', () => {
    const row = { memberId, name: 'Budi', role: 'operator', current: false, available: false, conflicts: ['travel_gap'], otherJobsThatDay: 2 };
    expect(OperatorCandidate.parse(row)).toEqual(row);
    expect(OperatorCandidate.safeParse({ ...row, conflicts: ['busy'] }).success).toBe(false);
  });

  it('the picker for the booking’s time, or for the time a waiting reschedule request asks for (6.6)', () => {
    expect(OperatorCandidatesQuery.parse({})).toEqual({ for: 'booking' });
    expect(OperatorCandidatesQuery.parse({ for: 'reschedule' })).toEqual({ for: 'reschedule' });
    expect(OperatorCandidatesQuery.safeParse({ for: 'later' }).success).toBe(false);
  });

  it('error codes', () => {
    expect(DispatchErrorCode.options).toEqual(['MEMBER_UNAVAILABLE', 'NOT_JOB_TAKER', 'JOB_STARTED', 'BOOKINGS_NEED_MEMBER', 'SAME_OPERATOR', 'SAME_PIC', 'NOT_QUOTE_JOB', 'PIC_JOB']);
  });

  it('12.4: assigning a PIC sends the booking version and the member; a quote job’s picker row names the days that clash', () => {
    expect(AssignPicRequest.parse({ version: 4, memberId })).toEqual({ version: 4, memberId });
    expect(AssignPicRequest.safeParse({ version: 4 }).success).toBe(false);
    const row = { memberId, name: 'Budi', role: 'admin', current: false, available: false, conflicts: ['on_leave'], conflictDates: ['2026-12-21'], otherJobsThatDay: 0 };
    expect(OperatorCandidate.parse(row)).toEqual(row);
    expect(OperatorCandidate.safeParse({ ...row, conflictDates: ['21 Dec'] }).success).toBe(false);
  });
});
