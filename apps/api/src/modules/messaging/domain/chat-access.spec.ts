import { describe, expect, it } from 'vitest';
import { chatAccess, type OperatorPeriod } from './chat-access.js';

const thread = { customerId: 'cust', orgId: 'org' };
const t = (h: number) => new Date(Date.UTC(2026, 11, 20, h));
const period = (o: Partial<OperatorPeriod> = {}): OperatorPeriod => ({ userId: 'op', joinedAt: t(1), leftAt: null, lastMessageId: null, ...o });

describe('who may read and write a thread', () => {
  it('its customer reads everything and writes', () => {
    expect(chatAccess({ userId: 'cust', member: null }, thread, [])).toEqual({ role: 'customer', canSend: true, readUntil: null, readUpTo: null });
  });

  it('another customer has no access', () => {
    expect(chatAccess({ userId: 'someone', member: null }, thread, [])).toBeNull();
  });

  it("the business's Owner and Admins always read everything and write", () => {
    expect(chatAccess({ userId: 'o', member: { orgId: 'org', role: 'owner' } }, thread, [])).toEqual({ role: 'owner', canSend: true, readUntil: null, readUpTo: null });
    expect(chatAccess({ userId: 'a', member: { orgId: 'org', role: 'admin' } }, thread, [])).toEqual({ role: 'admin', canSend: true, readUntil: null, readUpTo: null });
  });

  it("another business's staff have no access", () => {
    expect(chatAccess({ userId: 'a', member: { orgId: 'other', role: 'admin' } }, thread, [])).toBeNull();
    expect(chatAccess({ userId: 'op', member: { orgId: 'other', role: 'operator' } }, thread, [period()])).toBeNull();
  });

  it('an operator joined to a job reads the whole thread, earlier messages too, and writes', () => {
    expect(chatAccess({ userId: 'op', member: { orgId: 'org', role: 'operator' } }, thread, [period({ leftAt: t(2) }), period({ joinedAt: t(3) })])).toEqual({
      role: 'operator',
      canSend: true,
      readUntil: null,
      readUpTo: null,
    });
  });

  it('after leaving they read up to their last leaving line (by message id: a line written the same moment for the next operator stays hidden) and cannot write', () => {
    expect(chatAccess({ userId: 'op', member: { orgId: 'org', role: 'operator' } }, thread, [period({ leftAt: t(5), lastMessageId: 'm5' }), period({ leftAt: t(2), lastMessageId: 'm2' })])).toEqual({
      role: 'operator',
      canSend: false,
      readUntil: t(5),
      readUpTo: 'm5',
    });
  });

  it("an operator never given this customer's job has no access, and others' periods don't count", () => {
    expect(chatAccess({ userId: 'op', member: { orgId: 'org', role: 'operator' } }, thread, [])).toBeNull();
    expect(chatAccess({ userId: 'op', member: { orgId: 'org', role: 'operator' } }, thread, [period({ userId: 'op2' })])).toBeNull();
  });
});
