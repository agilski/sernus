import { Dimensions } from 'react-native';
import { i18n } from './i18n.js';

// React Native's Jest setup fakes a phone with text at 2x; tests start at the normal size (the app caps
// text at 1.5x, see MAX_FONT_SCALE in @sernus/mobile-ui), and a test that wants big text sets it.
Dimensions.set({ window: { ...Dimensions.get('window'), fontScale: 1 }, screen: { ...Dimensions.get('screen'), fontScale: 1 } });

// One English i18next instance for the components' tests, like the apps set up theirs.
void i18n;

// Reanimated has no native side in Jest: the pieces the components use, with every animation landing at
// once on its end value (as in the apps' setups).
jest.mock('react-native-reanimated', () => {
  const { useRef } = jest.requireActual<typeof import('react')>('react');
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    __esModule: true,
    default: { View },
    Easing: { linear: (t: number) => t, bezier: () => (t: number) => t },
    cancelAnimation: () => undefined,
    withTiming: <T,>(to: T) => to,
    withRepeat: <T,>(animation: T) => animation,
    useAnimatedStyle: (style: () => object) => style(),
    useSharedValue: <T,>(initial: T) => {
      const box = useRef({ value: initial, get: () => box.current.value, set: (next: T) => void (box.current.value = next) });
      return box.current;
    },
  };
});
