import { describe, expect, it } from 'vitest';
import { BookingOperatorsRegistry } from './booking-operators-registry.js';

describe('BookingOperatorsRegistry', () => {
  it('fails closed until dispatch registers, then forwards; only one source', async () => {
    const registry = new BookingOperatorsRegistry();
    await expect(registry.operatorsOf(['b1'])).rejects.toThrow('No booking operators source registered');
    const source = { operatorsOf: async () => new Map([['b1', 'm1']]), jobsOf: async () => ['b1'] };
    registry.use(source);
    expect(await registry.operatorsOf(['b1'])).toEqual(new Map([['b1', 'm1']]));
    expect(await registry.jobsOf('o', 'm1', new Date(0))).toEqual(['b1']);
    expect(() => registry.use(source)).toThrow('already registered');
  });
});
