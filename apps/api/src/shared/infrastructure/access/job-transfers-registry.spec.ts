import { describe, expect, it } from 'vitest';
import { JobTransfersRegistry } from './job-transfers-registry.js';

describe('JobTransfersRegistry', () => {
  it('fails closed until dispatch registers, then forwards; only one source', async () => {
    const registry = new JobTransfersRegistry();
    await expect(registry.jobsOf('o', 'm')).rejects.toThrow('No job transfers source registered');
    const source = { jobsOf: async () => ({ upcoming: ['b1'], started: [] }), transfer: async () => ['b1'] };
    registry.use(source);
    expect(await registry.jobsOf('o', 'm')).toEqual({ upcoming: ['b1'], started: [] });
    expect(await registry.transfer({ orgId: 'o', fromMemberId: 'm', toMemberId: 'n', by: 'u' })).toEqual(['b1']);
    expect(() => registry.use(source)).toThrow('already registered');
  });
});
