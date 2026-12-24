import type { Cipher, KeyValue, SecureKeyValue } from './storage.js';

export interface EncryptedStorageOptions {
  /** Where the sealed text goes (AsyncStorage). */
  storage: KeyValue;
  /** Where the key goes (Secure Store). */
  secure: SecureKeyValue;
  cipher: Cipher;
  keyName: string;
}

/**
 * AsyncStorage with every value sealed (AES-256-GCM); the key lives in Secure Store, made on the first
 * write. What can't be opened any more (key gone with a reinstall, data changed) is dropped.
 */
export interface EncryptedStorage extends KeyValue {
  /** Deletes the key: whatever is still sealed with it can never be opened again. */
  forgetKey(): Promise<void>;
}

export function createEncryptedStorage({ storage, secure, cipher, keyName }: EncryptedStorageOptions): EncryptedStorage {
  let key: Promise<string> | undefined;

  const theKey = (create: boolean): Promise<string | null> => {
    key ??= (async () => {
      const existing = await secure.getItem(keyName);
      if (existing) return existing;
      if (!create) throw new Error('no key');
      const fresh = await cipher.generateKey();
      await secure.setItem(keyName, fresh);
      return fresh;
    })();
    return key.catch(() => {
      key = undefined;
      return null;
    });
  };

  return {
    async getItem(name) {
      const sealed = await storage.getItem(name);
      if (sealed === null) return null;
      const k = await theKey(false);
      try {
        if (!k) throw new Error('no key');
        return await cipher.decrypt(sealed, k);
      } catch {
        await storage.removeItem(name);
        return null;
      }
    },
    async setItem(name, value) {
      const k = await theKey(true);
      if (!k) throw new Error('No encryption key');
      await storage.setItem(name, await cipher.encrypt(value, k));
    },
    removeItem: (name) => storage.removeItem(name),
    async forgetKey() {
      key = undefined;
      await secure.deleteItem(keyName);
    },
  };
}
