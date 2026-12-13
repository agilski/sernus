import { describe, expect, it } from 'vitest';
import { BookingFactsRegistry } from './booking-facts-registry.js';

const source = { ongoingWith: async () => 'b1', hasOngoing: async () => true, serviceInUse: async () => false, awaitingAnswer: async () => [] };

describe('BookingFactsRegistry', () => {
  it('answers from the registered source', async () => {
    const registry = new BookingFactsRegistry();
    registry.use(source);
    expect(await registry.ongoingWith('c', 'o')).toBe('b1');
    expect(await registry.hasOngoing('c')).toBe(true);
    expect(await registry.serviceInUse('s')).toBe(false);
  });

  it('fails closed before a source is registered, and takes only one', async () => {
    const registry = new BookingFactsRegistry();
    expect(() => registry.hasOngoing('c')).toThrow(/No booking facts source/);
    registry.use(source);
    expect(() => registry.use(source)).toThrow(/already registered/);
  });
});
