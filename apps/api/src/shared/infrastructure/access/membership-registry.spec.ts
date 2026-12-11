import { describe, expect, it } from 'vitest';
import { MembershipRegistry } from './membership-registry.js';

describe('MembershipRegistry', () => {
  it('answers through the source the providers module registered', async () => {
    const registry = new MembershipRegistry();
    registry.use({ findActive: async (userId) => (userId === 'u1' ? { orgId: 'o1', role: 'admin' } : null) });
    expect(await registry.findActive('u1')).toEqual({ orgId: 'o1', role: 'admin' });
    expect(await registry.findActive('u2')).toBeNull();
  });

  it('fails closed with no source, and takes only one', async () => {
    const registry = new MembershipRegistry();
    await expect(registry.findActive('u1')).rejects.toThrow(/no membership source/i);
    registry.use({ findActive: async () => null });
    expect(() => registry.use({ findActive: async () => null })).toThrow(/already/i);
  });
});
