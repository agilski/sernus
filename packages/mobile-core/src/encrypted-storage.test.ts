import { describe, expect, it } from 'vitest';
import { createEncryptedStorage } from './encrypted-storage.js';
import { memoryKeyValue, webCipher } from './testing/fakes.js';

const setup = () => {
  const storage = memoryKeyValue();
  const secure = memoryKeyValue();
  return { storage, secure, encrypted: createEncryptedStorage({ storage, secure, cipher: webCipher, keyName: 'sernus.outbox-key' }) };
};

describe('createEncryptedStorage', () => {
  it('writes only ciphertext to storage and reads the text back', async () => {
    const { storage, secure, encrypted } = setup();

    await encrypted.setItem('outbox', '{"address":"Jl. Melati 5"}');

    expect(storage.disk.get('outbox')).not.toContain('Melati');
    expect(secure.disk.get('sernus.outbox-key')).toBeTruthy();
    expect(await encrypted.getItem('outbox')).toBe('{"address":"Jl. Melati 5"}');
  });

  it('keeps one key: a second write and a fresh instance read with it', async () => {
    const { storage, secure, encrypted } = setup();
    await encrypted.setItem('a', 'one');
    const key = secure.disk.get('sernus.outbox-key');
    await encrypted.setItem('b', 'two');

    const again = createEncryptedStorage({ storage, secure, cipher: webCipher, keyName: 'sernus.outbox-key' });

    expect(secure.disk.get('sernus.outbox-key')).toBe(key);
    expect(await again.getItem('a')).toBe('one');
  });

  it('drops what it can no longer read (key gone, data changed) instead of failing', async () => {
    const { storage, secure, encrypted } = setup();
    await encrypted.setItem('outbox', 'secret');
    secure.disk.clear();

    const fresh = createEncryptedStorage({ storage, secure, cipher: webCipher, keyName: 'sernus.outbox-key' });

    expect(await fresh.getItem('outbox')).toBeNull();
    expect(storage.disk.has('outbox')).toBe(false);
  });

  it('answers null for nothing stored, and removes', async () => {
    const { storage, encrypted } = setup();

    expect(await encrypted.getItem('none')).toBeNull();
    await encrypted.setItem('x', 'y');
    await encrypted.removeItem('x');
    expect(storage.disk.size).toBe(0);
  });
});
