import { Text } from '@sernus/mobile-ui';
import { colors, radius, spacing } from '@sernus/ui-tokens';
import { Children, Fragment, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { MenuIcon, type MenuIconName } from './menu-icon';

/** A white card of menu rows with lines between them (C08 Profile). */
export function MenuCard({ children }: { children: ReactNode }) {
  const rows = Children.toArray(children).filter(Boolean);
  return (
    <View style={styles.card}>
      {rows.map((row, i) => (
        <Fragment key={i}>
          {i > 0 && <View style={styles.line} />}
          {row}
        </Fragment>
      ))}
    </View>
  );
}

export interface MenuRowProps {
  icon: MenuIconName;
  label: string;
  /** Grey text on the right (a count, the language). */
  value?: string;
  onPress: () => void;
}

/** One row: icon, label, optional value. Delete account's label is red. */
export function MenuRow({ icon, label, value, onPress }: MenuRowProps) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={value ? `${label}, ${value}` : label}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <MenuIcon name={icon} />
      <Text variant="button" weight="semibold" style={[styles.label, icon === 'delete' && styles.danger]}>
        {label}
      </Text>
      {value && (
        <Text variant="label" tone="muted">
          {value}
        </Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.neutral.white, borderRadius: radius.card, borderWidth: 1, borderColor: colors.neutral.line, overflow: 'hidden' },
  line: { height: 1, backgroundColor: colors.neutral.line, marginLeft: spacing[4] },
  row: { height: 56, flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing[2], gap: spacing[2] },
  pressed: { backgroundColor: colors.neutral.bg },
  label: { flex: 1 },
  danger: { color: colors.action.delete },
});
