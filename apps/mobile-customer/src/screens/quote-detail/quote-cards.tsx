import type { QuoteView, RefundView } from '@sernus/contracts';
import type { Locale } from '@sernus/i18n';
import { Text } from '@sernus/mobile-ui';
import { colors, formatRupiah, radius, spacing } from '@sernus/ui-tokens';
import { useTranslation } from 'react-i18next';
import { Image } from 'expo-image';
import { Linking, Pressable, StyleSheet, View } from 'react-native';

import { Avatar } from '@/components/avatar';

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

/** C06 4 Person in charge: who runs the job once the provider assigns them; until then, by when they will. */
export function PicCard({ name, firstDay }: { name: string | null; firstDay: string }) {
  const { t } = useTranslation('customer');
  return (
    <View testID="pic-card" style={styles.card}>
      <Text variant="micro" weight="bold" tone="muted" style={styles.label}>
        {t('quote.pic.title').toUpperCase()}
      </Text>
      {name ? (
        <View style={styles.row}>
          <Avatar name={name} size={40} />
          <View style={styles.grow}>
            <Text variant="button" weight="bold">
              {name}
            </Text>
            <Text variant="label" tone="muted">
              {t('quote.pic.role')}
            </Text>
          </View>
        </View>
      ) : (
        <Text tone="muted">{t('quote.pic.waiting', { date: firstDay })}</Text>
      )}
    </View>
  );
}

/** One line of a money card: a label and an amount, the last one bold. */
export interface MoneyLine {
  label: string;
  amount: number;
  strong?: boolean;
}

/** C06 4-6 Payment: the quote total (or final invoice), the deposit paid and the balance, all from the API. */
export function MoneyCard({ lines }: { lines: MoneyLine[] }) {
  const { t } = useTranslation('customer');
  return (
    <View testID="money-card" style={styles.card}>
      <Text variant="bodyLg" weight="bold">
        {t('quote.money.title')}
      </Text>
      {lines.map((line) => (
        <View key={line.label} style={styles.row}>
          <Text weight={line.strong ? 'bold' : 'regular'} tone={line.strong ? 'default' : 'muted'} style={styles.grow}>
            {line.label}
          </Text>
          <Text weight={line.strong ? 'bold' : 'medium'}>{formatRupiah(line.amount)}</Text>
        </View>
      ))}
    </View>
  );
}

/** C06 4 Cancellation and refund terms: the accepted quote's terms, and that cancelling goes through the provider (9c-9f: where they came from). */
export function BookedTermsCard({ body, cancelled = false }: { body: string; cancelled?: boolean }) {
  const { t } = useTranslation('customer');
  return (
    <View testID="booked-terms" style={styles.card}>
      <Text variant="bodyLg" weight="bold">
        {t('quote.bookedTerms.title')}
      </Text>
      <Text>{body}</Text>
      <Text variant="caption" tone="muted">
        {cancelled ? t('quote.bookedTerms.from') : t('quote.bookedTerms.note')}
      </Text>
    </View>
  );
}

/** C06 7 Receipt: the deposit, the balance, when it was paid (or completed, with nothing left to pay) and the total. */
export function QuoteReceiptCard({ deposit, balance, total, on, nothingLeft }: { deposit: number; balance: number; total: number; on: string | null; nothingLeft: boolean }) {
  const { t } = useTranslation('customer');
  const copy = 'quote.receipt';
  return (
    <View testID="quote-receipt" style={styles.card}>
      <Text variant="bodyLg" weight="bold">
        {t(`${copy}.title`)}
      </Text>
      <View style={styles.row}>
        <Text tone="muted" style={styles.grow}>
          {t(`${copy}.deposit`)}
        </Text>
        <Text weight="medium">{formatRupiah(deposit)}</Text>
      </View>
      <View style={styles.row}>
        <Text tone="muted" style={styles.grow}>
          {t(`${copy}.balance`)}
        </Text>
        <Text weight="medium">{formatRupiah(balance)}</Text>
      </View>
      {on && (
        <View style={styles.row}>
          <Text tone="muted" style={styles.grow}>
            {nothingLeft ? t(`${copy}.completedOn`) : t(`${copy}.paidOn`)}
          </Text>
          <Text weight="medium">{on}</Text>
        </View>
      )}
      <View style={styles.rule} />
      <View style={styles.row}>
        <Text weight="bold" style={styles.grow}>
          {t(`${copy}.total`)}
        </Text>
        <Text variant="title" weight="bold">
          {formatRupiah(total)}
        </Text>
      </View>
    </View>
  );
}

/**
 * C06 9c, 9e, 9f Refund: the deposit paid (when not all of it comes back), the refund, why (the customer
 * asked, or the provider's own words) and when it was cancelled.
 */
export function RefundCard({ refund, cancelledOn }: { refund: RefundView; cancelledOn: string }) {
  const { t } = useTranslation('customer');
  const copy = 'quote.refund';
  const rows: [string, string][] = [
    ...(refund.amount < refund.deposit ? [[t(`${copy}.depositPaid`), formatRupiah(refund.deposit)] as [string, string]] : []),
    [t(`${copy}.amount`), formatRupiah(refund.amount)],
    [t(`${copy}.reason`), refund.askedBy === 'customer' ? t(`${copy}.youAsked`) : refund.reason],
    [t(`${copy}.cancelled`), cancelledOn],
  ];
  return (
    <View testID="refund-card" style={styles.card}>
      <Text variant="bodyLg" weight="bold">
        {t(`${copy}.title`)}
      </Text>
      {rows.map(([label, value]) => (
        <View key={label} style={styles.daysRow}>
          <Text tone="muted">{label}</Text>
          <Text weight="medium" style={[styles.grow, styles.right]}>
            {value}
          </Text>
        </View>
      ))}
    </View>
  );
}

/**
 * C06 9d Transfer proof: the provider's proof of the refund (a short-lived storage link; no Sernus token
 * goes with it), the amount and when it was sent.
 */
export function RefundProofCard({ refund, sentOn }: { refund: RefundView; sentOn: string | null }) {
  const { t } = useTranslation('customer');
  const copy = 'quote.refund';
  const url = refund.proof?.status === 'ready' ? refund.proof.url : null;
  return (
    <View testID="refund-proof" style={styles.card}>
      <Text variant="bodyLg" weight="bold">
        {t(`${copy}.proofTitle`)}
      </Text>
      {url && (
        <Pressable accessibilityRole="imagebutton" accessibilityLabel={t(`${copy}.proofImage`)} onPress={() => void Linking.openURL(url)} style={styles.proof}>
          {/* A private proof: kept out of the image disk cache, like the payment receipt. */}
          <Image testID="refund-proof-image" source={refund.proof?.thumbnailUrl ?? url} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="none" />
        </Pressable>
      )}
      <View style={styles.row}>
        <Text tone="muted" style={styles.grow}>
          {t(`${copy}.sentAmount`)}
        </Text>
        <Text weight="medium">{formatRupiah(refund.amount)}</Text>
      </View>
      {sentOn && (
        <View style={styles.row}>
          <Text tone="muted" style={styles.grow}>
            {t(`${copy}.sentOn`)}
          </Text>
          <Text weight="medium">{sentOn}</Text>
        </View>
      )}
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
  label: { letterSpacing: 0.5 },
  proof: { height: 120, borderRadius: radius.card, overflow: 'hidden', backgroundColor: colors.grey.fill },
});
