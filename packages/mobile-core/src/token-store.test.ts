import { describe, expect, it } from 'vitest';
import { memoryKeyValue } from './testing/fakes.js';
import { createTokenStore } from './token-store.js';

describe('createTokenStore', () => {
  it('keeps both tokens together in the secure store, and forgets them on clear', async () => {
    const secure = memoryKeyValue();
    const store = createTokenStore(secure);

    expect(await store.read()).toBeNull();
    await store.write({ accessToken: 'a1', refreshToken: 'r1' });
    expect(await createTokenStore(secure).read()).toEqual({ accessToken: 'a1', refreshToken: 'r1' });

    await store.clear();
    expect(await store.read()).toBeNull();
    expect(secure.disk.size).toBe(0);
  });

  it('reads the secure store once, then answers from memory (every request asks)', async () => {
    const secure = memoryKeyValue();
    await createTokenStore(secure).write({ accessToken: 'a1', refreshToken: 'r1' });
    const store = createTokenStore(secure);
    await store.read();

    secure.disk.clear();

    expect(await store.read()).toEqual({ accessToken: 'a1', refreshToken: 'r1' });
  });

  it('treats an unreadable entry as signed out', async () => {
    const secure = memoryKeyValue();
    secure.disk.set('sernus.session', 'not json');

    expect(await createTokenStore(secure).read()).toBeNull();
  });
});
