import { Text } from '@sernus/mobile-ui';
import { colors, radius, spacing } from '@sernus/ui-tokens';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

/** 2d "Requested change": the current time (grey) beside the asked-for time (brand). */
export function RequestedCard({ current, next }: { current: string; next: string }) {
  const { t } = useTranslation('customer');
  return (
    <View style={styles.card}>
      <Text variant="button" weight="bold">
        {t('bookingDetail.requested.title')}
      </Text>
      <View style={styles.row}>
        <View style={[styles.box, styles.current]}>
          <Text variant="caption" tone="muted">
            {t('bookingDetail.requested.current')}
          </Text>
          <Text variant="label" weight="bold">
            {current}
          </Text>
        </View>
        <View style={[styles.box, styles.next]}>
          <Text variant="caption" tone="brand">
            {t('bookingDetail.requested.next')}
          </Text>
          <Text variant="label" weight="bold" tone="brand">
            {next}
          </Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { padding: spacing[4], gap: spacing[3], borderRadius: radius.card, backgroundColor: colors.neutral.white, borderWidth: 1, borderColor: colors.neutral.line },
  row: { flexDirection: 'row', gap: spacing[3] },
  box: { flex: 1, padding: spacing[3], gap: 2, borderRadius: 10, borderWidth: 1 },
  current: { backgroundColor: colors.grey.fill, borderColor: colors.grey.fill },
  next: { backgroundColor: colors.brand.primaryLight, borderColor: colors.brand.primary },
});
