import { colors, nativeFontFamily, spacing, typeScale } from '@sernus/ui-tokens';
import { StyleSheet, Text, View } from 'react-native';

import { profileCopy } from './copy';

export function ProfileScreen() {
  return (
    <View style={styles.container}>
      <Text style={styles.title}>{profileCopy.title}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: spacing[4], backgroundColor: colors.neutral[50] },
  title: {
    fontFamily: nativeFontFamily.semibold,
    fontSize: typeScale.title.size,
    lineHeight: typeScale.title.lineHeight,
    color: colors.neutral[900],
  },
});
