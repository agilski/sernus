import { Text } from '@sernus/mobile-ui';
import { colors, spacing } from '@sernus/ui-tokens';
import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

export interface CheckboxProps {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  error?: string;
}

/** The Figma checkbox: 20 square, 5 corners, Very Peri with a white tick when on; red border when required. */
export function Checkbox({ label, checked, onChange, error }: CheckboxProps) {
  return (
    <View>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityLabel={label}
        accessibilityState={{ checked }}
        accessibilityValue={error ? { text: error } : undefined}
        onPress={() => onChange(!checked)}
        style={styles.row}
      >
        <View testID="checkbox-box" style={[styles.box, checked ? styles.on : { borderColor: error ? colors.red.solid : colors.neutral.line }]}>
          {checked && (
            <Svg width={20} height={20} viewBox="0 0 20 20" fill="none" stroke={colors.neutral.white} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round">
              <Path d="M4.6 10 L8.8 14.2 L16 5.8" />
            </Svg>
          )}
        </View>
        <Text variant="label" weight="medium" style={styles.label}>
          {label}
        </Text>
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
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing[3] },
  box: { width: 20, height: 20, borderRadius: 5, borderWidth: 1.5, backgroundColor: colors.neutral.white, alignItems: 'center', justifyContent: 'center' },
  on: { backgroundColor: colors.brand.primary, borderColor: colors.brand.primary },
  label: { flex: 1 },
  error: { marginTop: spacing[2], color: colors.red.solid },
});
