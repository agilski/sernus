// Jest: every test renders with the app's i18n instance, as the root layout does in the app.
import './i18n';

// Every test runs against the shared MSW server; handlers added in a test end with it. MSW answers
// through Node's fetch, which jest-environment.js kept aside from Expo's.
import { server } from './test-server';

// The phone's stores, in memory: Secure Store (tokens, the outbox key) and AsyncStorage.
jest.mock('expo-secure-store', () => {
  const stored = new Map<string, string>();
  return {
    getItemAsync: jest.fn(async (key: string) => stored.get(key) ?? null),
    setItemAsync: jest.fn(async (key: string, value: string) => void stored.set(key, value)),
    deleteItemAsync: jest.fn(async (key: string) => void stored.delete(key)),
  };
});
// Safe-area insets of zero, without a native provider.
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
// Sheets (@expo/ui's native BottomSheet) as a plain view that shows while presented.
jest.mock('@expo/ui', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    BottomSheet: ({ isPresented, children }: { isPresented: boolean; children?: unknown }) =>
      isPresented ? createElement(View, { testID: 'bottom-sheet' }, children as never) : null,
  };
});
// ButtonBar measures its buttons before showing them, and Jest has no layout: show them in the bar's
// order instead (its own tests in mobile-ui cover measuring).
jest.mock('@sernus/mobile-ui', () => {
  const actual = jest.requireActual<typeof import('@sernus/mobile-ui')>('@sernus/mobile-ui');
  const { createElement, Fragment } = jest.requireActual<typeof import('react')>('react');
  return {
    ...actual,
    ButtonBar: ({ buttons }: import('@sernus/mobile-ui').ButtonBarProps) =>
      createElement(Fragment, null, ...actual.arrangeButtons(buttons, { width: null, gap: 0, natural: {} }).buttons.map((b) => createElement(Fragment, { key: b.key }, b.node))),
  };
});
jest.mock('@react-native-async-storage/async-storage', () => jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'));

declare global {
  var __nodeFetch: typeof fetch;
}
Object.defineProperty(globalThis, 'fetch', { value: globalThis.__nodeFetch, writable: true, configurable: true });

beforeAll(() => server.listen());
afterEach(() => {
  server.resetHandlers();
  jest.clearAllMocks();
});
afterAll(() => server.close());
