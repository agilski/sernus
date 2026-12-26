import { Text } from '@sernus/mobile-ui';
import { colors, radius, spacing } from '@sernus/ui-tokens';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { ReviewItem } from '@/components/review-item';
import { useProviderReviews } from '@/hooks/use-providers';

/** How many of the newest reviews the profile shows. */
const ON_PROFILE = 2;

/** C02 Reviews: the count, the two newest and "See all N reviews" (left out with none). */
export function ReviewsCard({ providerId, provider, count, now, onSeeAll }: { providerId: string; provider: string; count: number; now: Date; onSeeAll: () => void }) {
  const { t } = useTranslation('customer');
  const reviews = useProviderReviews(providerId, 'all');
  const items = reviews.data?.pages[0]?.items.slice(0, ON_PROFILE) ?? [];
  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <Text variant="bodyLg" weight="bold" accessibilityRole="header">
          {t('providerProfile.reviews')}
        </Text>
        <Text variant="label" weight="medium" tone="muted">
          {t('providerProfile.reviewCount', { count })}
        </Text>
      </View>
      {items.map((r) => (
        <ReviewItem key={r.id} review={r} provider={provider} now={now} />
      ))}
      <Pressable accessibilityRole="button" onPress={onSeeAll} style={styles.seeAll}>
        <Text variant="button" weight="semibold">
          {t('providerProfile.seeAllReviews', { count })}
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.neutral.white, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.neutral.line, padding: spacing[4], gap: spacing[3] },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  seeAll: { height: 44, borderRadius: radius.control, borderWidth: 1, borderColor: colors.neutral.line, alignItems: 'center', justifyContent: 'center' },
});
