import { Dimensions } from 'react-native';
// Jest: every test renders with the app's i18n instance, as the root layout does in the app.
import './i18n';

// Every test runs against the shared MSW server; handlers added in a test end with it. MSW answers
// through Node's fetch, which jest-environment.js kept aside from Expo's.
import { server } from './test-server';

// React Native's Jest setup fakes a phone with text at 2x; tests start at the normal size (the app caps
// text at 1.5x, see MAX_FONT_SCALE in @sernus/mobile-ui), and a test that wants big text sets it.
Dimensions.set({ window: { ...Dimensions.get('window'), fontScale: 1 }, screen: { ...Dimensions.get('screen'), fontScale: 1 } });

// The phone's stores, in memory: Secure Store (tokens, the outbox key) and AsyncStorage.
jest.mock('expo-secure-store', () => {
  const stored = new Map<string, string>();
  return {
    getItemAsync: jest.fn(async (key: string) => stored.get(key) ?? null),
    setItemAsync: jest.fn(async (key: string, value: string) => void stored.set(key, value)),
    deleteItemAsync: jest.fn(async (key: string) => void stored.delete(key)),
  };
});
jest.mock('@react-native-async-storage/async-storage', () => jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'));

declare global {
  var __nodeFetch: typeof fetch;
}
Object.defineProperty(globalThis, 'fetch', { value: globalThis.__nodeFetch, writable: true, configurable: true });

beforeAll(() => server.listen());
afterEach(() => server.resetHandlers());
afterAll(() => server.close());
