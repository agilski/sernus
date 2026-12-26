import type { PublicReview } from '@sernus/contracts';
import { Text } from '@sernus/mobile-ui';
import { colors, radius, spacing } from '@sernus/ui-tokens';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { LineIcon } from '@/components/line-icon';
import { initialsOf } from '@/utils/initials';
import { reviewAge } from '@/utils/profile-rules';

const STARS = [1, 2, 3, 4, 5] as const;

/** One review (C02 profile and Provider Reviews): initial, name, how long ago, stars, text, what was booked, and the provider's reply. */
export function ReviewItem({ review, provider, now }: { review: PublicReview; provider: string; now: Date }) {
  const { t } = useTranslation('customer');
  const copy = 'providerProfile';
  const name = review.authorName ?? t(`${copy}.aCustomer`);
  const age = reviewAge(review.postedAt, now);
  return (
    <View style={styles.item}>
      <View style={styles.head}>
        <View style={styles.initial} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Text variant="label" weight="bold" tone="brand">
            {initialsOf(name).slice(0, 1)}
          </Text>
        </View>
        <Text weight="bold" style={styles.name}>
          {name}
        </Text>
        <Text variant="caption" tone="muted">
          {age.unit === 'today' ? t(`${copy}.ago.today`) : t(`${copy}.ago.${age.unit}`, { count: age.count })}
        </Text>
      </View>
      <View style={styles.stars} accessible accessibilityLabel={t(`${copy}.stars`, { count: review.rating })}>
        {STARS.map((n) => (
          <LineIcon key={n} name="star" size={14} color={n <= review.rating ? colors.amber.mid : colors.grey.disabled} fill={n <= review.rating ? colors.amber.mid : colors.grey.disabled} />
        ))}
      </View>
      {review.comment ? <Text variant="label">{review.comment}</Text> : null}
      <Text variant="caption" weight="medium" tone="muted">
        {t(`${copy}.booked`, { service: review.serviceTitle })}
      </Text>
      {review.reply ? (
        <View style={styles.reply}>
          <Text variant="caption" weight="bold">
            {t(`${copy}.reviewsPage.reply`, { provider })}
          </Text>
          <Text variant="label">{review.reply.text}</Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  item: { backgroundColor: colors.neutral.bg, borderRadius: radius.control, padding: spacing[4], gap: spacing[2] },
  head: { flexDirection: 'row', alignItems: 'center', gap: spacing[2] },
  initial: { width: 32, height: 32, borderRadius: 16, backgroundColor: colors.brand.primaryLight, alignItems: 'center', justifyContent: 'center' },
  name: { flex: 1 },
  stars: { flexDirection: 'row', gap: 2 },
  reply: { backgroundColor: colors.neutral.white, borderRadius: radius.sm, padding: spacing[3], gap: 2 },
});
