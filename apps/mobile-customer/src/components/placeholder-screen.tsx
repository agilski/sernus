import { colors, nativeFontFamily, spacing } from '@sernus/ui-tokens';
import { StyleSheet, Text, View } from 'react-native';

/** Temporary screen body until the real screen is built from the Figma design. */
export function PlaceholderScreen({ title }: { title: string }) {
  return (
    <View style={styles.container}>
      <Text style={styles.title}>{title}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: spacing[4], backgroundColor: colors.neutral[50] },
  title: { fontFamily: nativeFontFamily.semibold, color: colors.neutral[700] },
});
