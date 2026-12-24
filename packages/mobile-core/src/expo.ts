import AsyncStorageModule, { type AsyncStorageStatic } from '@react-native-async-storage/async-storage';
import { AESEncryptionKey, AESSealedData, aesDecryptAsync, aesEncryptAsync } from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import type { Cipher, KeyValue, SecureKeyValue } from './storage.js';

/** The phones' stores and cipher for ./index (not unit tested: native modules). */

// A CommonJS package typed as ESM: under Node-style resolution its default export sits one level down.
const AsyncStorage = ((AsyncStorageModule as unknown as { default?: AsyncStorageStatic }).default ?? AsyncStorageModule) as AsyncStorageStatic;

export const secureStore: SecureKeyValue = {
  getItem: (key) => SecureStore.getItemAsync(key),
  setItem: (key, value) => SecureStore.setItemAsync(key, value),
  deleteItem: (key) => SecureStore.deleteItemAsync(key),
};

export const appStorage: KeyValue = {
  getItem: (key) => AsyncStorage.getItem(key),
  setItem: (key, value) => AsyncStorage.setItem(key, value),
  removeItem: (key) => AsyncStorage.removeItem(key),
};

/** AES-256-GCM in native code (expo-crypto): sealed text is the IV, ciphertext and tag, base64. */
export const expoCipher: Cipher = {
  async generateKey() {
    return (await AESEncryptionKey.generate()).encoded('base64');
  },
  async encrypt(plaintext, key) {
    const sealed = await aesEncryptAsync(new TextEncoder().encode(plaintext), await AESEncryptionKey.import(key, 'base64'));
    return sealed.combined('base64');
  },
  async decrypt(sealed, key) {
    const bytes = await aesDecryptAsync(AESSealedData.fromCombined(sealed), await AESEncryptionKey.import(key, 'base64'));
    return new TextDecoder().decode(bytes);
  },
};
