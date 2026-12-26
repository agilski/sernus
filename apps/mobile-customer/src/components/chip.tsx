import { Text } from '@sernus/mobile-ui';
import { colors, radius, spacing } from '@sernus/ui-tokens';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

export interface ChipProps {
  label: string;
  selected?: boolean;
  /** Greyed and not pressable (a city coming soon). */
  disabled?: boolean;
  /** `sm`: the 30 px chips in the Providers chip row; `md`: the 36 px chips in sheets and empty states. */
  size?: 'sm' | 'md';
  onPress?: () => void;
  /** Drawn before the label (the Filters button) or after it (a removable chip's ×). */
  start?: ReactNode;
  end?: ReactNode;
  /** A count on the right (the Filters badge). */
  badge?: number;
  accessibilityLabel?: string;
  /** `radio` for one-of choices, `checkbox` for pick-any, `button` for actions. */
  role?: 'radio' | 'checkbox' | 'button';
}

/** The C02 pill: white with a line, Very Peri soft and outlined when picked, grey when coming soon. */
export function Chip({ label, selected = false, disabled = false, size = 'md', onPress, start, end, badge, accessibilityLabel, role = 'radio' }: ChipProps) {
  const small = size === 'sm';
  return (
    <Pressable
      accessibilityRole={role}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={role === 'button' ? { disabled } : { checked: selected, disabled }}
      disabled={disabled}
      onPress={onPress}
      hitSlop={small ? spacing[2] : spacing[1]}
      style={[styles.chip, small ? styles.sm : styles.md, selected && styles.selected, disabled && styles.disabled]}
    >
      {start}
      <Text
        variant={small ? 'label' : 'body'}
        weight={selected ? 'bold' : small ? 'semibold' : 'medium'}
        tone={selected ? 'brand' : 'default'}
        style={disabled && styles.disabledText}
      >
        {label}
      </Text>
      {badge !== undefined && badge > 0 && (
        <View style={styles.badge}>
          <Text variant="micro" weight="bold" tone="inverse">
            {badge}
          </Text>
        </View>
      )}
      {end}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[1],
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.neutral.line,
    backgroundColor: colors.neutral.white,
  },
  sm: { height: 30, paddingHorizontal: spacing[3] },
  md: { height: 36, paddingHorizontal: spacing[4] },
  selected: { backgroundColor: colors.brand.primarySoft, borderColor: colors.brand.primary },
  disabled: { backgroundColor: colors.neutral.bg, borderColor: colors.grey.fill },
  disabledText: { color: colors.grey.placeholder },
  badge: {
    minWidth: 16,
    height: 16,
    borderRadius: radius.full,
    backgroundColor: colors.brand.primary,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
});
