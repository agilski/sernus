import type { ReviewHighlight } from '@sernus/contracts';
import { Text } from '@sernus/mobile-ui';
import { colors, radius, spacing } from '@sernus/ui-tokens';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';

import { LineIcon } from '@/components/line-icon';

const CARD_WIDTH = 300;
const GAP = spacing[3];
const STARS = [1, 2, 3, 4, 5] as const;

/**
 * C01 What customers say (design.md, 22 Dec 2026): three real reviews (stars, comment, "Tara W.") in a
 * carousel like How it works, the next card peeking, with dots. Home shows it only with three.
 */
export function CustomersSay({ reviews }: { reviews: readonly ReviewHighlight[] }) {
  const { t } = useTranslation('customer');
  const [current, setCurrent] = useState(0);
  const settle = (e: NativeSyntheticEvent<NativeScrollEvent>) => setCurrent(Math.max(0, Math.min(reviews.length - 1, Math.round(e.nativeEvent.contentOffset.x / (CARD_WIDTH + GAP)))));

  return (
    <View style={styles.section}>
      <Text variant="title" weight="bold" accessibilityRole="header" style={styles.title}>
        {t('home.customersSay.title')}
      </Text>
      <ScrollView
        testID="customers-say"
        horizontal
        showsHorizontalScrollIndicator={false}
        snapToInterval={CARD_WIDTH + GAP}
        disableIntervalMomentum
        decelerationRate="fast"
        contentContainerStyle={styles.track}
        onMomentumScrollEnd={settle}
      >
        {reviews.map((review) => (
          <View key={review.id} style={styles.card}>
            <View style={styles.stars} accessible accessibilityLabel={t('providerProfile.stars', { count: review.rating })}>
              {STARS.map((n) => {
                const tone = n <= review.rating ? colors.amber.mid : colors.grey.disabled;
                return <LineIcon key={n} name="star" size={11} color={tone} fill={tone} strokeWidth={1} />;
              })}
            </View>
            <Text variant="label" numberOfLines={2}>
              {review.comment}
            </Text>
            <Text variant="caption" weight="semibold" tone="muted" style={styles.author}>
              {review.authorName ?? t('providerProfile.aCustomer')}
            </Text>
          </View>
        ))}
      </ScrollView>
      <View style={styles.dots} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {reviews.map((review, i) => (
          <View key={review.id} style={[styles.dot, i === current && styles.dotOn]} />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { paddingTop: spacing[6], gap: spacing[3] },
  title: { paddingHorizontal: spacing[4] },
  track: { paddingHorizontal: spacing[4], gap: GAP },
  card: {
    width: CARD_WIDTH,
    padding: spacing[4],
    gap: spacing[2],
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.neutral.line,
    backgroundColor: colors.neutral.white,
  },
  stars: { flexDirection: 'row' },
  author: { marginTop: 'auto', paddingTop: spacing[1] },
  dots: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: spacing[2] },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.neutral.line },
  dotOn: { backgroundColor: colors.brand.primary },
});
