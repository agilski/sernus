import type { Cipher, KeyValue, SecureKeyValue } from '../storage.js';

/** AsyncStorage / Secure Store stand-ins that show what is on "disk". */
export function memoryKeyValue(): KeyValue & SecureKeyValue & { disk: Map<string, string> } {
  const disk = new Map<string, string>();
  return {
    disk,
    getItem: async (key) => disk.get(key) ?? null,
    setItem: async (key, value) => void disk.set(key, value),
    removeItem: async (key) => void disk.delete(key),
    deleteItem: async (key) => void disk.delete(key),
  };
}

const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const unb64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

/** AES-256-GCM through WebCrypto, standing in for expo-crypto's native AES in tests. */
export const webCipher: Cipher = {
  async generateKey() {
    return b64(crypto.getRandomValues(new Uint8Array(32)));
  },
  async encrypt(plaintext, key) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const k = await crypto.subtle.importKey('raw', unb64(key), 'AES-GCM', false, ['encrypt']);
    const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, new TextEncoder().encode(plaintext)));
    return b64(new Uint8Array([...iv, ...sealed]));
  },
  async decrypt(sealed, key) {
    const bytes = unb64(sealed);
    const k = await crypto.subtle.importKey('raw', unb64(key), 'AES-GCM', false, ['decrypt']);
    return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12) }, k, bytes.slice(12)));
  },
};
