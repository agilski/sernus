import { Text } from '@sernus/mobile-ui';
import { colors, spacing } from '@sernus/ui-tokens';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

/** Bookings assigned to the signed-in operator. */
export function JobsScreen() {
  const { t } = useTranslation();
  return (
    <View style={styles.container}>
      <Text tone="muted">{t('jobs.empty')}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: spacing[4], backgroundColor: colors.neutral[50] },
});
