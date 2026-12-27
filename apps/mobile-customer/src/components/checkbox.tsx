import { Text } from '@sernus/mobile-ui';
import { colors, spacing } from '@sernus/ui-tokens';
import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

export interface CheckboxProps {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  error?: string;
  /** Locked: a grey box and a muted label (Edit address on the default address). */
  disabled?: boolean;
  /** A grey line under the label (why it's locked). */
  helper?: string;
}

/** The Figma checkbox: 20 square, 5 corners, Very Peri with a white tick when on; red border when required; grey when locked. */
export function Checkbox({ label, checked, onChange, error, disabled = false, helper }: CheckboxProps) {
  return (
    <View>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityLabel={label}
        accessibilityHint={helper}
        accessibilityState={{ checked, disabled }}
        accessibilityValue={error ? { text: error } : undefined}
        disabled={disabled}
        onPress={() => onChange(!checked)}
        style={styles.row}
      >
        <View
          testID="checkbox-box"
          style={[styles.box, checked ? (disabled ? styles.locked : styles.on) : { borderColor: error ? colors.red.solid : colors.neutral.line }]}
        >
          {checked && (
            <Svg width={20} height={20} viewBox="0 0 20 20" fill="none" stroke={colors.neutral.white} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round">
              <Path d="M4.6 10 L8.8 14.2 L16 5.8" />
            </Svg>
          )}
        </View>
        <View style={styles.label}>
          <Text variant="label" weight="medium" tone={disabled ? 'muted' : 'default'}>
            {label}
          </Text>
          {helper ? (
            <Text variant="caption" tone="muted">
              {helper}
            </Text>
          ) : null}
        </View>
      </Pressable>
      {error ? (
        <Text variant="caption" weight="medium" style={styles.error}>
          {error}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing[3] },
  box: { width: 20, height: 20, borderRadius: 5, borderWidth: 1.5, backgroundColor: colors.neutral.white, alignItems: 'center', justifyContent: 'center' },
  on: { backgroundColor: colors.brand.primary, borderColor: colors.brand.primary },
  locked: { backgroundColor: colors.grey.disabled, borderColor: colors.grey.disabled },
  label: { flex: 1, gap: 2 },
  error: { marginTop: spacing[2], color: colors.red.solid },
});
