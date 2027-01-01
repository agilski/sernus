import { Text } from '@sernus/mobile-ui';
import { colors, radius } from '@sernus/ui-tokens';
import { ActivityIndicator, Pressable, StyleSheet } from 'react-native';

export type ActionLook = 'primary' | 'secondary' | 'secondaryDanger' | 'outlineDanger';

const looks: Record<ActionLook, { bg: string; border: string; text: string }> = {
  primary: { bg: colors.brand.primary, border: colors.brand.primary, text: colors.neutral.white },
  secondary: { bg: colors.neutral.white, border: colors.neutral.line, text: colors.neutral.ink },
  secondaryDanger: { bg: colors.neutral.white, border: colors.neutral.line, text: colors.red.text },
  outlineDanger: { bg: colors.neutral.white, border: colors.red.solid, text: colors.red.text },
};

/**
 * A footer button that shares its row with others (flex 1): Button has no white-with-red pair, so the
 * booking detail and the review screen draw these four looks.
 */
export function ActionButton({ label, look, enabled = true, loading = false, onPress }: { label: string; look: ActionLook; enabled?: boolean; loading?: boolean; onPress: () => void }) {
  const l = enabled ? looks[look] : { bg: colors.grey.fill, border: colors.grey.fill, text: colors.grey.disabled };
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !enabled, busy: loading }}
      disabled={!enabled || loading}
      onPress={onPress}
      style={({ pressed }) => [styles.action, { backgroundColor: l.bg, borderColor: l.border, transform: [{ scale: pressed ? 0.97 : 1 }] }]}
    >
      {loading ? (
        <ActivityIndicator color={l.text} />
      ) : (
        <Text variant="button" weight="semibold" style={{ color: l.text }}>
          {label}
        </Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  action: { flex: 1, height: 48, borderRadius: radius.control, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
});
