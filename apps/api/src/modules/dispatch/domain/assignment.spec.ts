import { describe, expect, it } from 'vitest';
import { RuleViolationError } from '../../../shared/domain/errors.js';
import { Assignment } from './assignment.js';

const ORG = '0190a000-0000-7000-8000-0000000000aa';
const B1 = '0190a000-0000-7000-8000-0000000000b1';
const M1 = '0190a000-0000-7000-8000-0000000000e1';
const M2 = '0190a000-0000-7000-8000-0000000000e2';
const ADMIN = '0190a000-0000-7000-8000-0000000000f1';
const now = new Date('2026-12-19T03:00:00Z');
const later = new Date('2026-12-19T05:00:00Z');

const first = () => Assignment.handOver(null, { id: 'a1', orgId: ORG, bookingId: B1, memberId: M1, by: ADMIN, reason: 'confirmed', now });

describe('Assignment (who does a booking’s job)', () => {
  it('the first operator comes with the confirm: OperatorAssigned with nobody before', () => {
    const { assignment, ended } = first();
    expect(ended).toBeNull();
    expect(assignment.snapshot()).toMatchObject({ bookingId: B1, memberId: M1, kind: 'operator', assignedBy: ADMIN, assignedAt: now, endedAt: null, endReason: null });
    expect(assignment.pullEvents()).toEqual([
      { type: 'OperatorAssigned', occurredAt: now, payload: { orgId: ORG, bookingId: B1, assignmentId: 'a1', memberId: M1, previousMemberId: null, assignedBy: ADMIN, reason: 'confirmed' } },
    ]);
  });

  it('a reassign ends the current one and names who had it', () => {
    const current = first().assignment;
    const { assignment, ended } = Assignment.handOver(current, { id: 'a2', orgId: ORG, bookingId: B1, memberId: M2, by: ADMIN, reason: 'reassigned', now: later });
    expect(ended?.snapshot()).toMatchObject({ id: 'a1', endedAt: later, endReason: 'reassigned' });
    expect(assignment.pullEvents()[0]?.payload).toMatchObject({ memberId: M2, previousMemberId: M1, reason: 'reassigned' });
  });

  it('a removed member’s job moves with end reason member_removed and keeps who moved it', () => {
    const { ended, assignment } = Assignment.handOver(first().assignment, { id: 'a2', orgId: ORG, bookingId: B1, memberId: M2, by: ADMIN, reason: 'member_removed', now: later });
    expect(ended?.snapshot().endReason).toBe('member_removed');
    expect(assignment.snapshot().assignedBy).toBe(ADMIN);
  });

  it('SAME_OPERATOR: handing it to whoever has it', () => {
    const error = (() => {
      try {
        Assignment.handOver(first().assignment, { id: 'a2', orgId: ORG, bookingId: B1, memberId: M1, by: ADMIN, reason: 'reassigned', now: later });
      } catch (e) {
        return e;
      }
    })();
    expect(error).toBeInstanceOf(RuleViolationError);
    expect((error as RuleViolationError).code).toBe('SAME_OPERATOR');
  });

  it('a job ends with its booking (cancelled or completed); ending twice changes nothing', () => {
    const a = first().assignment;
    expect(a.end('booking_ended', later)).toBe(true);
    expect(a.end('booking_ended', new Date('2026-12-20T00:00:00Z'))).toBe(false);
    expect(a.snapshot()).toMatchObject({ endedAt: later, endReason: 'booking_ended' });
  });
});

describe('A quote job’s person in charge (roadmap 12.4)', () => {
  const pic = (current: Assignment | null, memberId: string, at = now) =>
    Assignment.handOver(current, { id: current ? 'p2' : 'p1', orgId: ORG, bookingId: B1, memberId, by: ADMIN, reason: current ? 'changed' : 'assigned', now: at, kind: 'pic' });

  it('the first PIC: kind pic, PicAssigned with nobody before', () => {
    const { assignment, ended } = pic(null, M1);
    expect(ended).toBeNull();
    expect(assignment.snapshot()).toMatchObject({ kind: 'pic', memberId: M1, assignedBy: ADMIN });
    expect(assignment.pullEvents()).toEqual([
      { type: 'PicAssigned', occurredAt: now, payload: { orgId: ORG, bookingId: B1, assignmentId: 'p1', memberId: M1, previousMemberId: null, assignedBy: ADMIN, reason: 'assigned' } },
    ]);
  });

  it('a change ends the current PIC and names them; the same member again is SAME_PIC', () => {
    const current = pic(null, M1).assignment;
    const { assignment, ended } = pic(current, M2, later);
    expect(ended?.snapshot()).toMatchObject({ id: 'p1', endedAt: later, endReason: 'reassigned' });
    expect(assignment.snapshot().kind).toBe('pic');
    expect(assignment.pullEvents()[0]).toMatchObject({ type: 'PicAssigned', payload: { memberId: M2, previousMemberId: M1, reason: 'changed' } });
    const error = (() => {
      try {
        pic(assignment, M2, later);
      } catch (e) {
        return e;
      }
    })();
    expect((error as RuleViolationError).code).toBe('SAME_PIC');
  });
});
