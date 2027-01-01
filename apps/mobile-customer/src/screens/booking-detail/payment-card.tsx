import type { PaymentView } from '@sernus/contracts';
import { formatDateTime, type Locale } from '@sernus/i18n';
import { Text } from '@sernus/mobile-ui';
import { colors, formatRupiah, radius, spacing } from '@sernus/ui-tokens';
import { useTranslation } from 'react-i18next';
import { Linking, Pressable, StyleSheet, View } from 'react-native';

/**
 * C03 5c, 5d Payment: the method, amount and when it was submitted, and "View proof". The proof is a
 * short-lived storage link (an image or a PDF), opened by the phone; no Sernus token goes with it.
 */
export function PaymentCard({ payment, locale, zone }: { payment: PaymentView; locale: Locale; zone: string }) {
  const { t } = useTranslation('customer');
  const copy = 'bookingDetail.payment';
  const proof = payment.proof?.status === 'ready' ? payment.proof.url : null;
  return (
    <View style={styles.card}>
      <Text variant="bodyLg" weight="bold">
        {t(`${copy}.title`)}
      </Text>
      <Row label={t(`${copy}.method`)} value={t(`${copy}.methods.${payment.method}`)} />
      <Row label={t(`${copy}.amount`)} value={formatRupiah(payment.amount)} />
      <Row label={t(`${copy}.submitted`)} value={formatDateTime(payment.submittedAt, locale, zone)} />
      {proof ? (
        <Pressable accessibilityRole="link" onPress={() => void Linking.openURL(proof)} hitSlop={spacing[2]}>
          <Text variant="label" weight="semibold" tone="brand">
            {t(`${copy}.viewProof`)}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row}>
      <Text tone="muted" style={styles.grow}>
        {label}
      </Text>
      <Text>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.neutral.white, borderRadius: radius.card, borderWidth: 1, borderColor: colors.neutral.line, padding: spacing[4], gap: spacing[3] },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing[3] },
  grow: { flex: 1 },
});
