/** The phone's stores, passed in so the logic here runs in tests (the Expo versions are in ./expo). */

/** AsyncStorage's shape: app storage, not encrypted. */
export interface KeyValue {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

/** Secure Store's shape: the system keystore, for small secrets. */
export interface SecureKeyValue {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  deleteItem(key: string): Promise<void>;
}

/** AES-256-GCM with base64 keys and sealed text (expo-crypto on the phones). */
export interface Cipher {
  generateKey(): Promise<string>;
  encrypt(plaintext: string, key: string): Promise<string>;
  decrypt(sealed: string, key: string): Promise<string>;
}
