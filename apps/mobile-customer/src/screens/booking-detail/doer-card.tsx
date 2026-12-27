import type { DoerTitle } from '@sernus/contracts';
import { Text } from '@sernus/mobile-ui';
import { colors, radius, spacing } from '@sernus/ui-tokens';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { Avatar } from '@/components/avatar';

/** "YOUR TECHNICIAN": who is coming, in the category's words; "To be assigned" until an Admin picks someone. */
export function DoerCard({ name, doer, providerName }: { name: string | null; doer: DoerTitle; providerName: string }) {
  const { t } = useTranslation('customer');
  return (
    <View style={styles.card}>
      <Text variant="micro" weight="bold" tone="muted" style={styles.label}>
        {t(`bookingDetail.yourDoer.${doer}`).toUpperCase()}
      </Text>
      <View style={styles.row}>
        {name ? <Avatar name={name} size={40} /> : <View style={styles.empty} />}
        <View style={styles.text}>
          <Text variant="button" weight="bold">
            {name ?? t('bookingDetail.toBeAssigned')}
          </Text>
          <Text variant="label" tone="muted">
            {name ? t('bookingDetail.doerLine', { doer: t(`bookingDetail.doerTitle.${doer}`), provider: providerName }) : t('bookingDetail.assignedBefore')}
          </Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { padding: spacing[4], gap: spacing[3], borderRadius: radius.card, backgroundColor: colors.neutral.white, borderWidth: 1, borderColor: colors.neutral.line },
  label: { letterSpacing: 0.5 },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing[3] },
  empty: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.grey.fill },
  text: { flex: 1, gap: 2 },
});
