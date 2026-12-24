import { colors, nativeFontFamily, spacing, typeScale } from '@sernus/ui-tokens';
import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, View } from 'react-native';

/** Bookings assigned to the signed-in operator. */
export function JobsScreen() {
  const { t } = useTranslation();
  return (
    <View style={styles.container}>
      <Text style={styles.empty}>{t('jobs.empty')}</Text>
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
