import { Text } from '@sernus/mobile-ui';
import { colors } from '@sernus/ui-tokens';
import { StyleSheet, View } from 'react-native';

import { initialsOf } from '@/utils/initials';

/** The customer's initials on Pale Eggshell (C08 Profile header, Home header). */
export function Avatar({ name, size = 56 }: { name: string; size?: number }) {
  return (
    <View style={[styles.circle, { width: size, height: size, borderRadius: size / 2 }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Text variant={size >= 56 ? 'h3' : 'label'} weight="bold" tone="brand">
        {initialsOf(name)}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  circle: { backgroundColor: colors.brand.primaryLight, alignItems: 'center', justifyContent: 'center' },
});
