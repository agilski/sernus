import { validate, version } from 'uuid';
import { newId } from './id.js';

describe('newId', () => {
  it('returns a UUIDv7', () => {
    const id = newId();
    expect(validate(id)).toBe(true);
    expect(version(id)).toBe(7);
  });

  it('sorts by creation time', () => {
    const ids = Array.from({ length: 50 }, () => newId());
    expect([...ids].sort()).toEqual(ids);
  });
});
