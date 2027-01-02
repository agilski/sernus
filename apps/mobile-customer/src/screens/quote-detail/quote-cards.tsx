import type { QuoteView } from '@sernus/contracts';
import type { Locale } from '@sernus/i18n';
import { Text } from '@sernus/mobile-ui';
import { colors, formatRupiah, radius, spacing } from '@sernus/ui-tokens';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { quoteDays } from '@/utils/quote-detail';

/**
 * C06 Quote: "Revision N", the provider's lines (a quantity above one adds "150 × Rp 150.000" under the
 * line), the quote's own days (owner decided 2027-02-16), Subtotal, the Sernus admin fee (struck through
 * and "Free" while waived) and Total. Provider-written text isn't translated.
 */
export function QuoteCard({ quote, locale }: { quote: QuoteView; locale: Locale }) {
  const { t } = useTranslation('customer');
  const copy = 'quote.card';
  const days = quoteDays(quote.schedule, locale);
  return (
    <View testID="quote-card" style={styles.card}>
      <View style={styles.row}>
        <Text variant="bodyLg" weight="bold" style={styles.grow}>
          {t(`${copy}.title`)}
        </Text>
        <Text variant="label" tone="muted">
          {t(`${copy}.revision`, { revision: quote.revision })}
        </Text>
      </View>
      {quote.lines.map((line, i) => (
        <View key={i} style={styles.row}>
          <View style={styles.grow}>
            <Text tone="muted">{line.description}</Text>
            {line.qty > 1 && (
              <Text variant="caption" tone="muted">
                {t(`${copy}.lineQty`, { qty: line.qty, price: formatRupiah(line.unitPrice) })}
              </Text>
            )}
          </View>
          <Text weight="medium">{formatRupiah(line.amount)}</Text>
        </View>
      ))}
      {days.length > 0 && (
        <View style={styles.daysRow}>
          <Text tone="muted">{t(`${copy}.days`)}</Text>
          <View style={styles.daysValue}>
            {days.map((line) => (
              <Text key={line} weight="medium" style={styles.right}>
                {line}
              </Text>
            ))}
          </View>
        </View>
      )}
      <View style={styles.rule} />
      <View style={styles.row}>
        <Text tone="muted" style={styles.grow}>
          {t(`${copy}.subtotal`)}
        </Text>
        <Text weight="medium">{formatRupiah(quote.subtotal)}</Text>
      </View>
      <View style={styles.row}>
        <Text tone="muted" style={styles.grow}>
          {t(`${copy}.adminFee`)}
        </Text>
        {quote.adminFeeWaived ? (
          <>
            <Text tone="muted" style={styles.struck}>
              {formatRupiah(quote.adminFee)}
            </Text>
            <Text weight="bold" tone="brand">
              {t(`${copy}.free`)}
            </Text>
          </>
        ) : (
          <Text weight="medium">{formatRupiah(quote.adminFeeCharged)}</Text>
        )}
      </View>
      <View style={styles.row}>
        <Text weight="bold" style={styles.grow}>
          {t(`${copy}.total`)}
        </Text>
        <Text variant="title" weight="bold">
          {formatRupiah(quote.total)}
        </Text>
      </View>
    </View>
  );
}

/** C06 Deposit: "Deposit (30%)" and its amount, and who it is paid to. */
export function DepositCard({ deposit, providerName }: { deposit: NonNullable<QuoteView['deposit']>; providerName: string }) {
  const { t } = useTranslation('customer');
  return (
    <View testID="deposit-card" style={styles.card}>
      <Text variant="bodyLg" weight="bold">
        {t('quote.deposit.title')}
      </Text>
      <View style={styles.row}>
        <Text tone="muted" style={styles.grow}>
          {t('quote.deposit.amount', { percent: deposit.percent })}
        </Text>
        <Text weight="medium">{formatRupiah(deposit.amount)}</Text>
      </View>
      <View style={styles.row}>
        <Text tone="muted" style={styles.grow}>
          {t('quote.deposit.paidTo')}
        </Text>
        <Text weight="medium">{providerName}</Text>
      </View>
    </View>
  );
}

/** C06 Terms from the provider: their cancellation and refund terms, which accepting agrees to. */
export function TermsCard({ body }: { body: string }) {
  const { t } = useTranslation('customer');
  return (
    <View testID="terms-card" style={styles.card}>
      <Text variant="bodyLg" weight="bold">
        {t('quote.terms.title')}
      </Text>
      <Text>{body}</Text>
      <Text variant="caption" weight="medium" tone="muted">
        {t('quote.terms.agree')}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.neutral.white, borderRadius: radius.card, borderWidth: 1, borderColor: colors.neutral.line, padding: spacing[4], gap: spacing[3] },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing[3] },
  grow: { flex: 1 },
  daysRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing[4] },
  daysValue: { flex: 1, alignItems: 'flex-end' },
  right: { textAlign: 'right' },
  struck: { textDecorationLine: 'line-through' },
  rule: { height: 1, backgroundColor: colors.neutral.line },
});
