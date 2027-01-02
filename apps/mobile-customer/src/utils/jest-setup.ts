import { Dimensions } from 'react-native';
// Jest: every test renders with the app's i18n instance, as the root layout does in the app.
import './i18n';

// Every test runs against the shared MSW server; handlers added in a test end with it. MSW answers
// through Node's fetch, which jest-environment.js kept aside from Expo's.
import { server } from './test-server';

// React Native's Jest setup fakes a phone with text at 2x; tests start at the normal size (the app caps
// text at 1.5x, see MAX_FONT_SCALE in @sernus/mobile-ui), and a test that wants big text sets it.
Dimensions.set({ window: { ...Dimensions.get('window'), fontScale: 1 }, screen: { ...Dimensions.get('screen'), fontScale: 1 } });

// react-native-keyboard-controller's own mock (plain views; Jest has no keyboard).
jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));

// The phone's stores, in memory: Secure Store (tokens, the outbox key) and AsyncStorage.
jest.mock('expo-secure-store', () => {
  const stored = new Map<string, string>();
  return {
    getItemAsync: jest.fn(async (key: string) => stored.get(key) ?? null),
    setItemAsync: jest.fn(async (key: string, value: string) => void stored.set(key, value)),
    deleteItemAsync: jest.fn(async (key: string) => void stored.delete(key)),
  };
});
// Reanimated has no native side in Jest (and its own mock needs one): the pieces the app uses, with
// every animation landing at once on its end value.
jest.mock('react-native-reanimated', () => {
  const { useRef } = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  const entering = { delay: () => entering, duration: () => entering, withInitialValues: () => entering, easing: () => entering };
  return {
    __esModule: true,
    default: { View },
    Easing: { linear: (t: number) => t, bezier: () => (t: number) => t },
    cancelAnimation: () => undefined,
    FadeIn: entering,
    FadeInUp: entering,
    useReducedMotion: () => false,
    withTiming: <T,>(to: T) => to,
    withRepeat: <T,>(animation: T) => animation,
    useAnimatedStyle: (style: () => object) => style(),
    useSharedValue: <T,>(initial: T) => {
      const box = useRef({ value: initial, get: () => box.current.value, set: (next: T) => void (box.current.value = next) });
      return box.current;
    },
  };
});
// Lottie draws natively: a plain view in tests.
jest.mock('lottie-react-native', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return { __esModule: true, default: (props: object) => createElement(View, { testID: 'lottie', ...props }) };
});
// Safe-area insets of zero, without a native provider.
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);
// Sheets (@expo/ui's native BottomSheet) as a plain view that shows while presented.
jest.mock('@expo/ui', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    // snapPoints stays on the view, for tests of how a sheet opens.
    BottomSheet: ({ isPresented, snapPoints, children }: { isPresented: boolean; snapPoints?: unknown; children?: unknown }) =>
      isPresented ? createElement(View, { testID: 'bottom-sheet', snapPoints } as object, children as never) : null,
    RNHostView: ({ children }: { children?: unknown }) => createElement(View, { testID: 'rn-host-view' }, children as never),
  };
});
// The phone's date picker as a plain view: a test picks a day with
// fireEvent(screen.getByTestId('date-picker'), 'valueChange', {}, new Date(2026, 10, 21)).
jest.mock('@expo/ui/community/datetime-picker', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    DateTimePicker: (props: { onValueChange?: unknown; onDismiss?: unknown; minimumDate?: Date; maximumDate?: Date }) => createElement(View, { testID: 'date-picker', ...props } as object),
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
// The app's socket as a fake (utils/test-realtime.ts): no network, events pushed by tests with fakeRealtime.emit.
jest.mock('@sernus/api-client/realtime', () => jest.requireActual<typeof import('@/utils/test-realtime')>('@/utils/test-realtime').realtimeModule);
// Google Maps as a plain view: a test moves the map with fireEvent(screen.getByTestId('map'), 'cameraMove', { coordinates, zoom }),
// and reads camera moves the app asks for from jest.requireMock('expo-maps').setCameraPosition.
jest.mock('expo-maps', () => {
  const { createElement, useImperativeHandle } = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  const setCameraPosition = jest.fn(async () => undefined);
  const MapView = ({ ref, onCameraMove, children }: { ref?: import('react').Ref<unknown>; onCameraMove?: (e: unknown) => void; children?: unknown }) => {
    useImperativeHandle(ref, () => ({ setCameraPosition }));
    return createElement(View, { testID: 'map', onCameraMove } as object, children as never);
  };
  return { setCameraPosition, GoogleMaps: { View: MapView } };
});
// Location: allowed, the phone is at Jl. Melati 5 in Bekasi; tests change these with mockResolvedValueOnce.
jest.mock('expo-location', () => ({
  requestForegroundPermissionsAsync: jest.fn(async () => ({ granted: true, status: 'granted' })),
  getCurrentPositionAsync: jest.fn(async () => ({ coords: { latitude: -6.2383, longitude: 106.9756 } })),
  reverseGeocodeAsync: jest.fn(async () => [{ formattedAddress: 'Jl. Melati No. 5, Bekasi Selatan, Bekasi' }]),
  Accuracy: { Balanced: 3 },
}));
jest.mock('@react-native-async-storage/async-storage', () => jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'));

declare global {
  var __nodeFetch: typeof fetch;
}
Object.defineProperty(globalThis, 'fetch', { value: globalThis.__nodeFetch, writable: true, configurable: true });

beforeAll(() => server.listen());
afterEach(() => {
  server.resetHandlers();
  jest.clearAllMocks();
  jest.requireActual<typeof import('@/utils/test-realtime')>('@/utils/test-realtime').fakeRealtime.reset();
});
afterAll(() => server.close());
