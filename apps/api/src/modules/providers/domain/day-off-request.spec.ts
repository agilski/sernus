import { describe, expect, it } from 'vitest';
import { ForbiddenError } from '../../../shared/domain/errors.js';
import { DayOffRequest, type Person } from './day-off-request.js';

const T0 = new Date('2026-12-13T03:00:00.000Z');
const TODAY = '2026-12-13';
const ORG = 'org-1';
const owner: Person = { memberId: 'm-owner', userId: 'u-owner', role: 'owner' };
const admin: Person = { memberId: 'm-admin', userId: 'u-admin', role: 'admin' };
const admin2: Person = { memberId: 'm-admin2', userId: 'u-admin2', role: 'admin' };
const operator: Person = { memberId: 'm-op', userId: 'u-op', role: 'operator' };
const operator2: Person = { memberId: 'm-op2', userId: 'u-op2', role: 'operator' };

const ask = (by: Person, forWhom: Person, dates = ['2026-12-21', '2026-12-22']) =>
  DayOffRequest.create({ id: 'r1', orgId: ORG, by, member: forWhom, dates, today: TODAY, now: T0 });

describe('Days off: who asks, who approves (roadmap 5.3)', () => {
  it('an Operator’s own request waits for approval and raises DayOffRequested', () => {
    const r = ask(operator, operator);
    expect(r.snapshot()).toMatchObject({ status: 'pending', memberId: 'm-op', requestedBy: 'u-op', decidedBy: null });
    expect(r.pullEvents().map((e) => e.type)).toEqual(['DayOffRequested']);
    expect(r.pullActivity()).toEqual([]);
  });

  it('an Admin’s own waits for the Owner; the Owner’s own applies at once', () => {
    expect(ask(admin, admin).snapshot().status).toBe('pending');
    const own = ask(owner, owner);
    expect(own.snapshot()).toMatchObject({ status: 'approved', decidedBy: 'u-owner', decidedAt: T0 });
    expect(own.pullEvents().map((e) => e.type)).toEqual(['DaysOffSet']);
    expect(own.pullActivity()).toEqual([{ orgId: ORG, memberId: 'm-owner', kind: 'days_off_set', actorId: 'u-owner', dates: ['2026-12-21', '2026-12-22'], at: T0 }]);
  });

  it('set directly by someone who may approve: the Owner for anyone, an Admin for Operators', () => {
    expect(ask(owner, admin).snapshot().status).toBe('approved');
    expect(ask(admin, operator).snapshot().status).toBe('approved');
    expect(() => ask(admin, admin2)).toThrow(ForbiddenError);
    expect(() => ask(admin, owner)).toThrow(ForbiddenError);
    expect(() => ask(operator, operator2)).toThrow(ForbiddenError);
  });

  it('dates from today up to a year ahead, on the business’s calendar', () => {
    expect(ask(operator, operator, [TODAY]).snapshot().days.map((d) => d.date)).toEqual([TODAY]);
    expect(() => ask(operator, operator, ['2026-12-12'])).toThrow(expect.objectContaining({ code: 'DATE_OUT_OF_RANGE' }));
    expect(ask(operator, operator, ['2027-12-13']).snapshot().status).toBe('pending');
    expect(() => ask(operator, operator, ['2027-12-14'])).toThrow(expect.objectContaining({ code: 'DATE_OUT_OF_RANGE' }));
  });

  it('approve or decline as a whole, by someone who may manage that member', () => {
    const r = ask(operator, operator);
    expect(() => r.decide('approve', operator, operator, T0)).toThrow(ForbiddenError);
    r.pullEvents();
    r.decide('approve', admin, operator, T0);
    expect(r.snapshot()).toMatchObject({ status: 'approved', decidedBy: 'u-admin' });
    expect(r.pullEvents().map((e) => e.type)).toEqual(['DaysOffSet']);
    expect(r.pullActivity()).toMatchObject([{ kind: 'days_off_set', actorId: 'u-admin', dates: ['2026-12-21', '2026-12-22'] }]);
    expect(() => r.decide('decline', admin, operator, T0)).toThrow(expect.objectContaining({ code: 'NOT_PENDING' }));

    const adminsOwn = ask(admin, admin);
    expect(() => adminsOwn.decide('approve', admin, admin, T0)).toThrow(ForbiddenError);
    expect(() => adminsOwn.decide('approve', admin2, admin, T0)).toThrow(ForbiddenError);
    adminsOwn.decide('decline', owner, admin, T0);
    expect(adminsOwn.snapshot()).toMatchObject({ status: 'declined', decidedBy: 'u-owner' });
    // Declined dates free up, so they can be asked for again.
    expect(adminsOwn.snapshot().days.every((d) => d.cancelledAt !== null)).toBe(true);
  });

  it('withdraw a pending request: the member, or someone who may manage them', () => {
    const r = ask(operator, operator);
    expect(() => r.cancel(operator2, operator, T0, TODAY)).toThrow(ForbiddenError);
    r.cancel(operator, operator, T0, TODAY);
    expect(r.snapshot().status).toBe('withdrawn');
    expect(r.snapshot().days.every((d) => d.cancelledAt !== null)).toBe(true);
    expect(() => r.cancel(operator, operator, T0, TODAY)).toThrow(expect.objectContaining({ code: 'REQUEST_CLOSED' }));
    const byAdmin = ask(operator, operator);
    byAdmin.cancel(admin, operator, T0, TODAY);
    expect(byAdmin.snapshot().status).toBe('withdrawn');
  });

  it('cancel an approved request: its upcoming days go, past ones stay as history', () => {
    const r = ask(admin, operator, ['2026-12-14', '2026-12-15', '2026-12-16']);
    r.pullActivity();
    const later = new Date('2026-12-15T03:00:00.000Z');
    r.cancel(operator, operator, later, '2026-12-15');
    expect(r.snapshot().status).toBe('approved');
    expect(r.snapshot().days.map((d) => [d.date, d.cancelledAt !== null])).toEqual([
      ['2026-12-14', false],
      ['2026-12-15', true],
      ['2026-12-16', true],
    ]);
    expect(r.pullEvents().map((e) => e.type)).toEqual(['DaysOffSet', 'DaysOffCancelled']);
    expect(r.pullActivity()).toEqual([{ orgId: ORG, memberId: 'm-op', kind: 'days_off_cancelled', actorId: 'u-op', dates: ['2026-12-15', '2026-12-16'], at: later }]);
    expect(() => r.cancel(operator, operator, later, '2026-12-17')).toThrow(expect.objectContaining({ code: 'NOTHING_UPCOMING' }));
  });

  it('the days that count as leave: approved and not cancelled', () => {
    const r = ask(admin, operator, ['2026-12-14', '2026-12-15']);
    expect(r.leaveDates()).toEqual(['2026-12-14', '2026-12-15']);
    expect(ask(operator, operator).leaveDates()).toEqual([]);
  });
});
