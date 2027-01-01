import type { MyReview, PaymentView } from '@sernus/contracts';
import { formatDate, formatDateTime, type Locale } from '@sernus/i18n';
import { Text } from '@sernus/mobile-ui';
import { colors, formatRupiah, radius, spacing } from '@sernus/ui-tokens';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { LineIcon } from '@/components/line-icon';
import { dateOn } from '@/utils/booking-dates';

const STARS = [1, 2, 3, 4, 5] as const;

/** C03 6 Receipt: the confirmed payment's total, when and how (owner: no receipt number or download for now). */
export function ReceiptCard({ payment, locale, zone }: { payment: PaymentView; locale: Locale; zone: string }) {
  const { t } = useTranslation('customer');
  return (
    <View testID="receipt-card" style={styles.card}>
      <Text variant="bodyLg" weight="bold">
        {t('bookingDetail.receipt.title')}
      </Text>
      <View style={styles.row}>
        <Text weight="bold" style={styles.grow}>
          {t('bookingDetail.receipt.total')}
        </Text>
        <Text variant="h3" weight="bold">
          {formatRupiah(payment.amount)}
        </Text>
      </View>
      {payment.decidedAt && <Row label={t('bookingDetail.receipt.paidOn')} value={formatDateTime(payment.decidedAt, locale, zone)} />}
      <Row label={t('bookingDetail.receipt.method')} value={t(`bookingDetail.payment.methods.${payment.method}`)} />
    </View>
  );
}

/**
 * C03 6b–6h YOUR REVIEW: the stars, Edited, the date and the comment; Edit while it can change (a day
 * after posting, or while Sernus asked, with Delete); what Sernus did; and the provider's reply.
 */
export function MyReviewCard({ review, providerName, now, locale, zone, onEdit, onDelete }: { review: MyReview; providerName: string; now: number; locale: Locale; zone: string; onEdit: () => void; onDelete: () => void }) {
  const { t } = useTranslation('customer');
  const copy = 'bookingDetail.myReview';
  const sernus = review.sernus;
  const asked = sernus?.action === 'asked' && sernus.askedUntil !== null && now < Date.parse(sernus.askedUntil);
  const editable = !review.hidden && (asked || now < Date.parse(review.editableUntil));
  return (
    <View testID="my-review-card" style={styles.card}>
      <View style={styles.row}>
        <Text variant="caption" weight="bold" tone="muted" style={[styles.grow, styles.caps]}>
          {t(`${copy}.title`)}
        </Text>
        {editable && <Link label={t(`${copy}.edit`)} onPress={onEdit} />}
        {asked && <Link label={t(`${copy}.delete`)} danger onPress={onDelete} />}
      </View>
      <View style={styles.meta}>
        <View style={styles.stars} accessible accessibilityLabel={t('review.star', { count: review.rating })}>
          {STARS.map((n) => (
            <LineIcon key={n} name="star" size={16} color={n <= review.rating ? colors.amber.mid : colors.grey.disabled} fill={n <= review.rating ? colors.amber.mid : 'none'} />
          ))}
        </View>
        {review.editedAt && (
          <View style={styles.edited}>
            <Text variant="caption" weight="semibold" tone="muted">
              {t(`${copy}.edited`)}
            </Text>
          </View>
        )}
        <Text variant="caption" tone="muted">
          {formatDate(dateOn(review.editedAt ?? review.postedAt, zone), locale)}
        </Text>
      </View>
      {review.comment ? (
        <Text variant="label" tone={review.hidden ? 'muted' : 'default'}>
          {review.comment}
        </Text>
      ) : null}
      {sernus && (
        <View style={[styles.box, asked ? styles.askedBox : styles.greyBox]}>
          <Text variant="label" weight="bold" style={asked && styles.askedText}>
            {t(`${copy}.${sernus.action}.title`)}
          </Text>
          {(sernus.action === 'asked' || sernus.action === 'hidden') && (
            <Text variant="caption" tone={asked ? 'default' : 'muted'} style={asked && styles.askedText}>
              {t(`${copy}.reason`, { reason: t(`${copy}.reasons.${sernus.reason}`) })}
            </Text>
          )}
          {sernus.note ? (
            <Text variant="caption" tone={asked ? 'default' : 'muted'} style={asked && styles.askedText}>
              {t(`${copy}.note`, { note: sernus.note })}
            </Text>
          ) : null}
          {asked && sernus.askedUntil && (
            <Text variant="caption" style={styles.askedText}>
              {t(`${copy}.asked.until`, { date: formatDateTime(sernus.askedUntil, locale, zone) })}
            </Text>
          )}
          {sernus.action === 'hidden' && (
            <Text variant="caption" tone="muted">
              {t(`${copy}.hidden.body`)}
            </Text>
          )}
        </View>
      )}
      {review.reply ? (
        <View style={[styles.box, styles.greyBox]}>
          <Text variant="caption" weight="bold">
            {t(`${copy}.reply`, { provider: providerName })}
          </Text>
          <Text variant="label">{review.reply.text}</Text>
        </View>
      ) : null}
    </View>
  );
}

function Link({ label, danger = false, onPress }: { label: string; danger?: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={spacing[2]}>
      <Text variant="label" weight="bold" tone={danger ? 'danger' : 'brand'}>
        {label}
      </Text>
    </Pressable>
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
  caps: { textTransform: 'uppercase' },
  meta: { flexDirection: 'row', alignItems: 'center', gap: spacing[2] },
  stars: { flexDirection: 'row', gap: 2 },
  edited: { backgroundColor: colors.grey.fill, borderRadius: radius.sm, paddingHorizontal: spacing[2], paddingVertical: 2 },
  box: { borderRadius: radius.control, padding: spacing[3], gap: spacing[1] },
  askedBox: { backgroundColor: colors.countdown.bg },
  askedText: { color: colors.countdown.fg },
  greyBox: { backgroundColor: colors.neutral.bg },
});
