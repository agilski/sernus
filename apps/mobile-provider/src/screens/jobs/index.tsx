import { colors, nativeFontFamily, spacing, typeScale } from '@sernus/ui-tokens';
import { StyleSheet, Text, View } from 'react-native';

import { jobsCopy } from './copy';

/** Bookings assigned to the signed-in operator. */
export function JobsScreen() {
  return (
    <View style={styles.container}>
      <Text style={styles.empty}>{jobsCopy.empty}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: spacing[4], backgroundColor: colors.neutral[50] },
  empty: {
    fontFamily: nativeFontFamily.regular,
    fontSize: typeScale.body.size,
    lineHeight: typeScale.body.lineHeight,
    color: colors.neutral[500],
  },
});
