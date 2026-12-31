import { describe, expect, it } from 'vitest';
import { TripFactsRegistry } from './trip-facts-registry.js';

const source = { arrivalsOf: async () => ({ trips: 3, onTime: 2 }) };

describe('TripFactsRegistry', () => {
  it('answers from the registered source', async () => {
    const registry = new TripFactsRegistry();
    registry.use(source);
    expect(await registry.arrivalsOf('o')).toEqual({ trips: 3, onTime: 2 });
  });

  it('fails before a source is registered, and takes only one', () => {
    const registry = new TripFactsRegistry();
    expect(() => registry.arrivalsOf('o')).toThrow(/No trip facts source/);
    registry.use(source);
    expect(() => registry.use(source)).toThrow(/already registered/);
  });
});
