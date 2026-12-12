import { describe, expect, it } from 'vitest';
import { NotFoundError } from '../../../shared/domain/errors.js';
import { Invite } from './invite.js';
import { Member } from './member.js';

const T0 = new Date('2026-12-11T03:00:00Z');
const DAY = 24 * 60 * 60 * 1000;
const at = (days: number) => new Date(T0.getTime() + days * DAY);
const id = (n: number) => `0193a1b2-0000-7000-8000-${String(n).padStart(12, '0')}`;
const ORG = id(1);
const owner = id(901);
const admin = id(902);
const joiner = id(903);

const invite = () =>
  Invite.create({ id: id(10), orgId: ORG, role: 'operator', createdBy: admin, now: T0, codeHash: 'hash', codeSealed: 'sealed', linkHash: 'link-hash', linkSealed: 'link-sealed' });

describe('Invite', () => {
  it('is pending for 7 days, then expired (TM-01, TM-03)', () => {
    const i = invite();
    expect(i.expiresAt).toEqual(at(7));
    expect(i.statusAt(at(7 - 0.001))).toBe('pending');
    expect(i.statusAt(at(7))).toBe('expired');
  });

  it('is used once: joining makes the member, with who invited and the role (TM-02)', () => {
    const i = invite();
    const member = i.accept({ memberId: id(20), userId: joiner, now: at(1) });
    expect(i.statusAt(at(1))).toBe('used');
    expect(member.snapshot()).toMatchObject({ id: id(20), orgId: ORG, userId: joiner, role: 'operator', status: 'active', joinedAt: at(1), removedAt: null });
    expect(member.pullEvents()).toEqual([{ type: 'MemberJoined', occurredAt: at(1), payload: { orgId: ORG, memberId: id(20), userId: joiner, role: 'operator' } }]);
    expect(member.pullActivity()).toEqual([{ orgId: ORG, memberId: id(20), kind: 'joined', actorId: admin, role: 'operator', previousRole: null, at: at(1) }]);
    expect(() => i.accept({ memberId: id(21), userId: id(904), now: at(1) })).toThrow(expect.objectContaining({ code: 'INVITE_USED' }));
  });

  it('can’t be used once expired or revoked', () => {
    expect(() => invite().accept({ memberId: id(20), userId: joiner, now: at(8) })).toThrow(expect.objectContaining({ code: 'INVITE_EXPIRED' }));
    const revoked = invite();
    revoked.revoke(at(1));
    expect(revoked.statusAt(at(1))).toBe('revoked');
    expect(() => revoked.accept({ memberId: id(20), userId: joiner, now: at(2) })).toThrow(expect.objectContaining({ code: 'INVITE_REVOKED' }));
  });

  it('revokes only while pending; resends only once expired (TM-05)', () => {
    const used = invite();
    used.accept({ memberId: id(20), userId: joiner, now: at(1) });
    expect(() => used.revoke(at(2))).toThrow(expect.objectContaining({ code: 'INVITE_NOT_PENDING' }));
    expect(() => invite().retireForResend(at(3))).toThrow(expect.objectContaining({ code: 'INVITE_NOT_EXPIRED' }));
    const expired = invite();
    expired.retireForResend(at(8));
    expect(expired.statusAt(at(8))).toBe('revoked');
  });
});

const member = (role: 'owner' | 'admin' | 'operator', userId = joiner, takesJobs = role === 'owner') =>
  Member.restore({ id: id(30), orgId: ORG, userId, role, status: 'active', joinedAt: T0, removedAt: null, takesJobs });

describe('Member', () => {
  it('removal ends the membership, with an event and the activity line', () => {
    const m = member('operator');
    m.remove({ by: admin, now: at(1) });
    expect(m.snapshot().removedAt).toEqual(at(1));
    expect(m.pullEvents()).toEqual([{ type: 'MemberRemoved', occurredAt: at(1), payload: { orgId: ORG, memberId: id(30), userId: joiner, by: admin } }]);
    expect(m.pullActivity()).toMatchObject([{ kind: 'removed', actorId: admin, role: 'operator' }]);
  });

  it('the Owner stays; nobody removes themselves (TM-13)', () => {
    expect(() => member('owner', owner).remove({ by: owner, now: T0 })).toThrow(expect.objectContaining({ code: 'OWNER_STAYS' }));
    expect(() => member('owner').remove({ by: owner, now: T0 })).toThrow(expect.objectContaining({ code: 'OWNER_STAYS' }));
    expect(() => member('admin', admin).remove({ by: admin, now: T0 })).toThrow(expect.objectContaining({ code: 'NOT_YOURSELF' }));
  });

  it('role change is logged with the role before; same role changes nothing (TM-07)', () => {
    const m = member('operator');
    expect(m.changeRole('admin', { by: owner, now: at(1) })).toBe(true);
    expect(m.role).toBe('admin');
    expect(m.pullActivity()).toEqual([{ orgId: ORG, memberId: id(30), kind: 'role_changed', actorId: owner, role: 'admin', previousRole: 'operator', at: at(1) }]);
    expect(m.changeRole('admin', { by: owner, now: at(2) })).toBe(false);
    expect(m.pullActivity()).toEqual([]);
    expect(() => member('owner', owner).changeRole('admin', { by: owner, now: T0 })).toThrow(expect.objectContaining({ code: 'OWNER_STAYS' }));
  });

  it('a removed member can’t be changed again', () => {
    const m = member('operator');
    m.remove({ by: admin, now: at(1) });
    expect(() => m.remove({ by: admin, now: at(2) })).toThrow(NotFoundError);
  });

  it('Takes jobs: Operators always; the Owner and Admins by their switch (5.1)', () => {
    expect(member('operator').takesJobs).toBe(true);
    expect(member('owner', owner).takesJobs).toBe(true);
    expect(member('admin', admin).takesJobs).toBe(false);
    const a = member('admin', admin);
    expect(a.setTakesJobs(true)).toBe(true);
    expect(a.takesJobs).toBe(true);
    expect(a.setTakesJobs(true)).toBe(false);
    expect(() => member('operator').setTakesJobs(false)).toThrow(expect.objectContaining({ code: 'OPERATORS_TAKE_JOBS' }));
    const o = member('owner', owner);
    expect(o.setTakesJobs(false)).toBe(true);
    expect(o.takesJobs).toBe(false);
  });

  it('a new member joins with the switch off; promoted Operators start with it off', () => {
    const m = invite().accept({ memberId: id(20), userId: joiner, now: at(1) });
    expect(m.snapshot().takesJobs).toBe(false);
    const promoted = member('operator');
    promoted.changeRole('admin', { by: owner, now: at(1) });
    expect(promoted.takesJobs).toBe(false);
  });
});
