import { Text } from '@sernus/mobile-ui';
import { colors, spacing } from '@sernus/ui-tokens';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';

import { LineIcon } from '@/components/line-icon';

/** design.md → Motion: the spinner shows at least this long, then the tick before Booking sent opens. */
const MIN_SPIN_MS = 300;
const TICK_MS = 400;
const CIRCLE = 52;
const CORNER = 10;
const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export interface SubmitButtonProps {
  label: string;
  /** Sends the booking; true when it was made. */
  onSubmit: () => Promise<boolean>;
  /** After the tick. */
  onDone: () => void;
}

/**
 * Submit Booking (design.md → Motion): pressed, it shrinks into a 52 px circle with a spinner (at
 * least 0.3 s), then a tick; on failure it grows back into the button. Reduced motion keeps the
 * button's size and only swaps the label for the spinner and tick.
 */
export function SubmitButton({ label, onSubmit, onDone }: SubmitButtonProps) {
  const reduced = useReducedMotion();
  const [phase, setPhase] = useState<'idle' | 'busy' | 'done'>('idle');
  const [full, setFull] = useState(0);
  const width = useSharedValue(0);
  const fullWidth = useSharedValue(0);
  const mounted = useRef(true);
  useEffect(() => () => void (mounted.current = false), []);

  useEffect(() => {
    if (!full) return;
    fullWidth.set(full);
    const target = phase === 'idle' || reduced ? full : CIRCLE;
    width.set(withTiming(target, { duration: 220, easing: EASE_OUT }));
  }, [phase, full, reduced, width, fullWidth]);

  // The 10-corner button rounds into the circle as it narrows.
  const shape = useAnimatedStyle(() => {
    const w = width.get();
    const f = fullWidth.get();
    if (!w || f <= CIRCLE) return {};
    return { width: w, alignSelf: 'center', borderRadius: CORNER + ((CIRCLE / 2 - CORNER) * (f - w)) / (f - CIRCLE) };
  });

  const press = async () => {
    if (phase !== 'idle') return;
    setPhase('busy');
    const started = Date.now();
    const ok = await onSubmit();
    await wait(Math.max(0, MIN_SPIN_MS - (Date.now() - started)));
    if (!mounted.current) return;
    if (!ok) return setPhase('idle');
    setPhase('done');
    await wait(TICK_MS);
    if (mounted.current) onDone();
  };

  return (
    <View style={styles.track} onLayout={(e) => setFull(e.nativeEvent.layout.width)}>
      <Animated.View style={[styles.button, shape]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={label}
          accessibilityState={{ busy: phase !== 'idle' }}
          onPress={() => void press()}
          style={({ pressed }) => [styles.press, pressed && phase === 'idle' && styles.pressed]}
        >
          {phase === 'idle' ? (
            <Text variant="button" weight="semibold" numberOfLines={1} style={styles.label}>
              {label}
            </Text>
          ) : phase === 'busy' ? (
            <ActivityIndicator color={colors.neutral.white} />
          ) : (
            <LineIcon name="check" size={24} color={colors.neutral.white} strokeWidth={2.6} />
          )}
        </Pressable>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  track: { marginTop: spacing[4] },
  button: { alignSelf: 'stretch', height: CIRCLE, borderRadius: CORNER, backgroundColor: colors.brand.primary, overflow: 'hidden' },
  press: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing[2] },
  pressed: { transform: [{ scale: 0.97 }] },
  label: { color: colors.neutral.white },
});
