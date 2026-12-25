import { act, renderHook } from '@testing-library/react-native';
import { AccessibilityInfo, Animated, Easing } from 'react-native';

import { riseIn, stackTransition, tabTransition, useReducedMotion, usePageTransitions } from './page-transition.js';

type ChangeListener = (enabled: boolean) => void;

/** The phone's Reduce motion setting, which tests can switch while a hook is mounted. */
function mockReduceMotion(initial: boolean) {
  let listener: ChangeListener | undefined;
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(initial);
  jest.spyOn(AccessibilityInfo, 'addEventListener').mockImplementation(((_event: string, handler: ChangeListener) => {
    listener = handler;
    return { remove: () => (listener = undefined) };
  }) as typeof AccessibilityInfo.addEventListener);
  return { set: (enabled: boolean) => listener?.(enabled), isListening: () => listener !== undefined };
}

afterEach(() => jest.restoreAllMocks());

const styleAt = (progress: number) => {
  const { sceneStyle } = riseIn({ current: { progress: new Animated.Value(progress) as unknown as Animated.AnimatedInterpolation<number> } });
  const flat = sceneStyle as { opacity: Animated.AnimatedInterpolation<number>; transform: { translateY: Animated.AnimatedInterpolation<number> }[] };
  const read = (value: Animated.AnimatedInterpolation<number>) => (value as unknown as { __getValue(): number }).__getValue();
  return { opacity: read(flat.opacity), translateY: read(flat.transform[0]!.translateY) };
};

describe('page transitions (design.md → Page transition)', () => {
  it('opens and closes pages with the native fade from the bottom, 220 ms on iOS, the back swipe running it in reverse', () => {
    expect(stackTransition(false)).toEqual({ animation: 'fade_from_bottom', animationDuration: 220, animationMatchesGesture: true });
  });

  it('switches bottom tabs with a 220 ms fade-and-rise on the design curve', () => {
    const { transitionSpec, sceneStyleInterpolator } = tabTransition(false);

    expect(transitionSpec).toEqual({ animation: 'timing', config: { duration: 220, easing: expect.any(Function) } });
    expect(sceneStyleInterpolator).toBe(riseIn);
  });

  it('uses the design curve cubic-bezier(.2, .8, .2, 1) for tabs', () => {
    const { transitionSpec } = tabTransition(false);
    const designCurve = Easing.bezier(0.2, 0.8, 0.2, 1);

    for (const t of [0.1, 0.25, 0.5, 0.75, 0.9]) expect(transitionSpec.config.easing!(t)).toBeCloseTo(designCurve(t), 5);
  });

  it('shows the tab in place and opaque when it is the current one, and 8 px lower and clear on either side', () => {
    expect(styleAt(0)).toEqual({ opacity: 1, translateY: 0 });
    expect(styleAt(1)).toEqual({ opacity: 0, translateY: 8 });
    expect(styleAt(-1)).toEqual({ opacity: 0, translateY: 8 });
  });

  it('changes pages and tabs instantly with Reduce motion on', () => {
    expect(stackTransition(true)).toEqual({ animation: 'none' });
    expect(tabTransition(true)).toEqual({ animation: 'none' });
  });
});

describe('useReducedMotion', () => {
  it('follows the phone setting, also when it changes while the app is open', async () => {
    const phone = mockReduceMotion(true);
    const { result } = await renderHook(() => useReducedMotion());

    expect(result.current).toBe(true);
    await act(async () => phone.set(false));
    expect(result.current).toBe(false);
  });

  it('stops listening when the screen goes away', async () => {
    const phone = mockReduceMotion(false);
    const { unmount } = await renderHook(() => useReducedMotion());

    expect(phone.isListening()).toBe(true);
    await unmount();
    expect(phone.isListening()).toBe(false);
  });
});

describe('usePageTransitions', () => {
  it('hands layouts the stack and tab options for the current setting', async () => {
    const phone = mockReduceMotion(false);
    const { result } = await renderHook(() => usePageTransitions());

    expect(result.current.stack).toEqual(stackTransition(false));
    await act(async () => phone.set(true));
    expect(result.current).toEqual({ stack: stackTransition(true), tabs: tabTransition(true) });
  });
});
