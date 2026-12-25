import { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, Easing } from 'react-native';

/**
 * One page transition in both apps (design.md → Page transition, 25 Dec 2026): a page fades in while
 * rising 8 px. Opening and closing a page is the native stack's `fade_from_bottom` (owner decided
 * 2026-12-25: on Android it keeps the platform's own timing, 350 ms and an 8% rise, rather than
 * overriding the library's animation files; iOS takes the 220 ms). Bottom tab switches use the
 * design's exact fade-and-rise. With Reduce motion on, pages and tabs change instantly.
 */

const RISE_PX = 8;
const IN_MS = 220;
/** The design curve cubic-bezier(.2, .8, .2, 1). */
const RISE_EASING = Easing.bezier(0.2, 0.8, 0.2, 1);

type StackTransition =
  | { animation: 'fade_from_bottom'; animationDuration: number; animationMatchesGesture: true }
  | { animation: 'none' };

/** Native stack options for every page change. `animationDuration` only applies on iOS. */
export function stackTransition(reduced: boolean): StackTransition {
  if (reduced) return { animation: 'none' };
  return { animation: 'fade_from_bottom', animationDuration: IN_MS, animationMatchesGesture: true };
}

interface SceneProgress {
  /** 0 for the tab on screen, -1 or 1 for a tab to its left or right. */
  current: { progress: Animated.AnimatedInterpolation<number> };
}

/** A tab scene: in place and opaque when current, 8 px lower and clear on either side. */
export function riseIn({ current }: SceneProgress) {
  return {
    sceneStyle: {
      opacity: current.progress.interpolate({ inputRange: [-1, 0, 1], outputRange: [0, 1, 0] }),
      transform: [{ translateY: current.progress.interpolate({ inputRange: [-1, 0, 1], outputRange: [RISE_PX, 0, RISE_PX] }) }],
    },
  };
}

const TAB_RISE = {
  transitionSpec: { animation: 'timing', config: { duration: IN_MS, easing: RISE_EASING } },
  sceneStyleInterpolator: riseIn,
} as const;

/** Bottom tab options: the fade-and-rise, or no animation with Reduce motion on. */
export function tabTransition(reduced: false): typeof TAB_RISE;
export function tabTransition(reduced: true): { animation: 'none' };
export function tabTransition(reduced: boolean): typeof TAB_RISE | { animation: 'none' };
export function tabTransition(reduced: boolean) {
  return reduced ? { animation: 'none' } : TAB_RISE;
}

/** The phone's Reduce motion setting, kept up to date while the app is open. */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    let current = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((enabled) => {
      if (current) setReduced(enabled);
    });
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced);
    return () => {
      current = false;
      subscription.remove();
    };
  }, []);
  return reduced;
}

/** The stack and tab options for layouts: `<Stack screenOptions={{ ...stack }}>`, `<Tabs screenOptions={{ ...tabs }}>`. */
export function usePageTransitions() {
  const reduced = useReducedMotion();
  return { stack: stackTransition(reduced), tabs: tabTransition(reduced) };
}
