import type { ReviewStarsFilter, ReviewSummary } from '@sernus/contracts';
import { intlLocale, isLocale, type Locale } from '@sernus/i18n';
import { Button, FormBanner, Text, TopBar } from '@sernus/mobile-ui';
import { colors, radius, spacing } from '@sernus/ui-tokens';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, FlatList, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Chip } from '@/components/chip';
import { LineIcon } from '@/components/line-icon';
import { ReviewItem } from '@/components/review-item';
import { useNow } from '@/hooks/use-now';
import { usePickedAddress, useProviderProfile, useProviderReviews } from '@/hooks/use-providers';

const FILTERS: ReviewStarsFilter[] = ['all', '5', '4', '3_and_below'];
const STARS = [5, 4, 3, 2, 1] as const;

/** C02 Provider Reviews: the average and a bar per star, the star filter, then every review newest first (20 a page). */
export function ProviderReviewsScreen({ id }: { id: string }) {
  const { t, i18n } = useTranslation('customer');
  const copy = 'providerProfile';
  const locale = isLocale(i18n.language) ? i18n.language : 'en';
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const picked = usePickedAddress();
  const profile = useProviderProfile(id, picked.address?.id ?? null, { enabled: picked.ready });
  const [stars, setStars] = useState<ReviewStarsFilter>('all');
  const reviews = useProviderReviews(id, stars);
  const now = new Date(useNow(false));

  const name = profile.data?.name ?? '';
  const summary = reviews.data?.pages[0]?.summary ?? null;
  const items = reviews.data?.pages.flatMap((p) => p.items) ?? [];
  const filterLabel = (f: ReviewStarsFilter) =>
    f === 'all' ? t(`${copy}.reviewsPage.all`) : f === '3_and_below' ? t(`${copy}.reviewsPage.threeAndBelow`) : t(`${copy}.stars`, { count: Number(f) });
  const filteredCount = summary && stars !== 'all' ? (stars === '3_and_below' ? summary.breakdown[3] + summary.breakdown[2] + summary.breakdown[1] : summary.breakdown[stars === '5' ? 5 : 4]) : null;

  const header = (
    <View style={styles.header}>
      {summary ? <Summary summary={summary} locale={locale} /> : null}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
        {FILTERS.map((f) => (
          <Chip key={f} label={filterLabel(f)} selected={stars === f} onPress={() => setStars(f)} />
        ))}
      </ScrollView>
      <Text variant="label" tone="muted">
        {filteredCount !== null
          ? stars === '3_and_below'
            ? t(`${copy}.reviewsPage.filteredLow`, { count: filteredCount })
            : t(`${copy}.reviewsPage.filtered`, { count: filteredCount, stars: filterLabel(stars) })
          : t(`${copy}.reviewsPage.newestFirst`)}
      </Text>
    </View>
  );

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <TopBar title={name ? t(`${copy}.reviewsPage.title`, { provider: name }) : ''} backLabel={t(`${copy}.back`)} onBack={() => router.back()} />
      {reviews.isError && items.length === 0 ? (
        <View style={styles.problem}>
          <FormBanner tone="problem" message={t(`${copy}.reviewsPage.loadFailed`)} />
          <Button variant="secondary" label={t(`${copy}.tryAgain`)} onPress={() => void reviews.refetch()} />
        </View>
      ) : (
        <FlatList
          data={items}
          keyExtractor={(r) => r.id}
          ListHeaderComponent={header}
          contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + spacing[6] }]}
          renderItem={({ item }) => <ReviewItem review={item} provider={name} now={now} />}
          onEndReached={() => reviews.hasNextPage && !reviews.isFetchingNextPage && void reviews.fetchNextPage()}
          onEndReachedThreshold={0.5}
          ListEmptyComponent={
            reviews.isPending || reviews.isPlaceholderData ? (
              <ActivityIndicator color={colors.brand.primary} style={styles.loading} />
            ) : (
              <Text tone="muted" style={styles.none}>
                {t(`${copy}.reviewsPage.none`)}
              </Text>
            )
          }
          ListFooterComponent={reviews.isFetchingNextPage ? <ActivityIndicator color={colors.brand.primary} /> : undefined}
        />
      )}
    </View>
  );
}

function Summary({ summary, locale }: { summary: ReviewSummary; locale: Locale }) {
  const { t } = useTranslation('customer');
  const top = Math.max(1, ...STARS.map((s) => summary.breakdown[s]));
  return (
    <View style={styles.summary}>
      <View style={styles.average}>
        <Text variant="h2" weight="bold">
          {summary.average === null ? '–' : new Intl.NumberFormat(intlLocale(locale), { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(summary.average)}
        </Text>
        <LineIcon name="star" size={18} color={colors.amber.mid} fill={colors.amber.mid} />
        <Text variant="caption" tone="muted">
          {t('providerProfile.reviewCount', { count: summary.count })}
        </Text>
      </View>
      <View style={styles.bars}>
        {STARS.map((s) => (
          <View key={s} style={styles.barRow}>
            <Text variant="caption" style={styles.barStar}>
              {s}
            </Text>
            <View style={styles.track}>
              <View style={[styles.fill, { width: `${(summary.breakdown[s] / top) * 100}%` }]} />
            </View>
            <Text variant="caption" tone="muted" style={styles.barCount}>
              {summary.breakdown[s]}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.neutral.bg },
  problem: { padding: spacing[4], gap: spacing[3] },
  list: { padding: spacing[4], gap: spacing[3] },
  header: { gap: spacing[3], marginBottom: spacing[1] },
  chips: { gap: spacing[2] },
  loading: { marginTop: spacing[8] },
  none: { textAlign: 'center', marginTop: spacing[8] },
  summary: { flexDirection: 'row', gap: spacing[4], backgroundColor: colors.neutral.white, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.neutral.line, padding: spacing[4] },
  average: { alignItems: 'center', justifyContent: 'center', gap: spacing[1], minWidth: 72 },
  bars: { flex: 1, gap: spacing[1] },
  barRow: { flexDirection: 'row', alignItems: 'center', gap: spacing[2] },
  barStar: { width: 10 },
  track: { flex: 1, height: 6, borderRadius: 3, backgroundColor: colors.grey.fill, overflow: 'hidden' },
  fill: { height: 6, borderRadius: 3, backgroundColor: colors.amber.mid },
  barCount: { width: 32, textAlign: 'right' },
});
