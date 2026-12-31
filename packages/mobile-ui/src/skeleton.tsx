import { colors, typeScale } from '@sernus/ui-tokens';
import { createContext, useContext, useEffect, useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useSharedValue, withRepeat, withTiming, type SharedValue } from 'react-native-reanimated';
import { Defs, LinearGradient, Rect, Stop, Svg } from 'react-native-svg';

import { useReducedMotion } from './page-transition.js';
import type { TextVariant } from './text.js';

/** A load shorter than this shows no skeleton, so fast loads don't flash (design.md → Loading placeholders). */
export const SKELETON_DELAY_MS = 300;
/** One sweep of the shimmer band, left to right, linear, repeating. */
const SWEEP_MS = 1400;
/** A text bar is never wider than this. */
const MAX_LINE_WIDTH = 230;

/**
 * True once `loading` has lasted SKELETON_DELAY_MS, and false again the moment it ends: the content
 * then replaces the skeleton at once (no fade).
 */
export function useShowSkeleton(loading: boolean): boolean {
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (!loading) {
      setShow(false);
      return;
    }
    const timer = setTimeout(() => setShow(true), SKELETON_DELAY_MS);
    return () => clearTimeout(timer);
  }, [loading]);
  return loading && show;
}

/** The shimmer's progress (0 → 1), shared by every block so they sweep in step; null with reduce motion. */
const Shimmer = createContext<SharedValue<number> | null>(null);

export interface SkeletonProps {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}

/**
 * A loading placeholder: the loaded screen's own cards and rows with the data drawn as grey blocks
 * (`SkeletonLine`, `SkeletonBlock`). It runs one shimmer loop for all its blocks and reads as a single
 * "Loading" element to screen readers.
 */
export function Skeleton({ children, style }: SkeletonProps) {
  const { t } = useTranslation('common');
  const reduced = useReducedMotion();
  const progress = useSharedValue(0);
  useEffect(() => {
    if (reduced) return;
    progress.set(0);
    progress.set(withRepeat(withTiming(1, { duration: SWEEP_MS, easing: Easing.linear }), -1, false));
    return () => cancelAnimation(progress);
  }, [reduced, progress]);
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={t('loading')} style={style}>
      <Shimmer.Provider value={reduced ? null : progress}>{children}</Shimmer.Provider>
    </View>
  );
}

export interface SkeletonBlockProps {
  width: ViewStyle['width'];
  height: number;
  /** The corner radius of what loads there (avatar: half the size, photo: the card's corner). */
  radius?: number;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/** A photo, avatar, pill, chip or button while it loads: a grey block of the same shape. */
export function SkeletonBlock({ width, height, radius = 0, style, testID }: SkeletonBlockProps) {
  const progress = useContext(Shimmer);
  return (
    <View testID={testID} style={[styles.bone, style, { width, height, borderRadius: radius }]}>
      {progress && <Band progress={progress} />}
    </View>
  );
}

export interface SkeletonLineProps {
  /** The font size of the text that loads there. */
  size: number;
  /** The line's own width (capped at 230). */
  width: number;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/** A line of text while it loads: a round-ended bar 62% of the type size tall (at least 8). */
export function SkeletonLine({ size, width, style, testID }: SkeletonLineProps) {
  const height = Math.max(8, Math.round(size * 0.62));
  return <SkeletonBlock width={Math.min(width, MAX_LINE_WIDTH)} height={height} radius={height / 2} style={style} testID={testID} />;
}

export interface SkeletonTextProps {
  /** The text style of the line that loads there. */
  variant: TextVariant;
  width: number;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/** One line of a `Text` variant while it loads: its bar, centred in the style's line height. */
export function SkeletonText({ variant, width, style, testID }: SkeletonTextProps) {
  const type = typeScale[variant];
  return (
    <View style={[styles.textBox, style, { height: type.lineHeight }]}>
      <SkeletonLine size={type.size} width={width} testID={testID} />
    </View>
  );
}

/** The lighter band (`neutral.bg`) crossing one block, soft at both edges. */
function Band({ progress }: { progress: SharedValue<number> }) {
  const id = `shimmer${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const moving = useAnimatedStyle(() => ({ transform: [{ translateX: `${-100 + 200 * progress.get()}%` }] }));
  return (
    <Animated.View testID="skeleton-shimmer" pointerEvents="none" style={[StyleSheet.absoluteFill, moving]}>
      <Svg width="100%" height="100%" viewBox="0 0 1 1" preserveAspectRatio="none">
        <Defs>
          <LinearGradient id={id} x1="0" y1="0" x2="1" y2="0">
            <Stop offset="0" stopColor={colors.neutral.line} />
            <Stop offset="0.5" stopColor={colors.neutral.bg} />
            <Stop offset="1" stopColor={colors.neutral.line} />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="1" height="1" fill={`url(#${id})`} />
      </Svg>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  bone: { backgroundColor: colors.neutral.line, overflow: 'hidden' },
  textBox: { justifyContent: 'center' },
});
