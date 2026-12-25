import { colors, radius, spacing } from '@sernus/ui-tokens';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { Text } from './text.js';

export type ButtonVariant = 'primary' | 'secondary' | 'danger';
export type ButtonSize = 'lg' | 'md';

export interface ButtonProps {
  label: string;
  onPress: () => void;
  /** `primary` is the main action (Very Peri); `secondary` is white with a line border; `danger` is a filled red confirm (Log out, Delete account). */
  variant?: ButtonVariant;
  /** `lg` 52 tall (forms, bottom bars), `md` 48 (inside cards). */
  size?: ButtonSize;
  disabled?: boolean;
  /** Waiting for the request: a spinner replaces the label and presses are ignored. */
  loading?: boolean;
  testID?: string;
}

const HEIGHT: Record<ButtonSize, number> = { lg: 52, md: 48 };

/** A full-width button as the Figma frames draw it. Pair buttons with `ButtonBar` for the order rule. */
export function Button({ label, onPress, variant = 'primary', size = 'lg', disabled = false, loading = false, testID }: ButtonProps) {
  const look = disabled ? looks.disabled : looks[variant];
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled, busy: loading }}
      disabled={disabled || loading}
      onPress={onPress}
      style={({ pressed }) => [styles.base, { height: HEIGHT[size] }, look.box, pressed && styles.pressed]}
    >
      <View style={loading && styles.hidden}>
        <Text variant="button" weight="semibold" style={{ color: look.text }}>
          {label}
        </Text>
      </View>
      {loading && <ActivityIndicator testID="button-spinner" color={look.text} style={StyleSheet.absoluteFill} />}
    </Pressable>
  );
}

const looks = {
  primary: { box: { backgroundColor: colors.brand.primary }, text: colors.neutral.white },
  secondary: { box: { backgroundColor: colors.neutral.white, borderWidth: 1.5, borderColor: colors.neutral.line }, text: colors.neutral.ink },
  danger: { box: { backgroundColor: colors.action.delete }, text: colors.neutral.white },
  disabled: { box: { backgroundColor: colors.grey.fill }, text: colors.grey.placeholder },
} as const;

const styles = StyleSheet.create({
  base: { borderRadius: radius.control, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing[4] },
  pressed: { opacity: 0.85 },
  hidden: { opacity: 0 },
});
