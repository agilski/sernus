import { LocalDate, localized, type Category, type ProviderCard as Card } from '@sernus/contracts';
import { formatDate, isLocale } from '@sernus/i18n';
import { useAuth } from '@sernus/mobile-core';
import { Button, FormBanner, Text } from '@sernus/mobile-ui';
import { colors, radius, spacing } from '@sernus/ui-tokens';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Chip } from '@/components/chip';
import { LineIcon } from '@/components/line-icon';
import { LocationChip } from '@/components/location-chip';
import { LogInGate } from '@/components/log-in-gate';
import { ProviderCard } from '@/components/provider-card';
import { useNow } from '@/hooks/use-now';
import { useAreas, useCategories, usePickedAddress, useProviderSearch, useToggleSaved } from '@/hooks/use-providers';
import { NO_FILTERS, filterCount, pickWhen, searchQuery, sortOf, toggleArea, type ProviderFilters } from '@/utils/provider-filters';
import { providerSearch, useProviderSearchState } from '@/utils/provider-search-store';

import { FilterSheet } from './filter-sheet';

/**
 * C02 Providers: search bar, chip row (Filters, picked city and date, categories), the count and
 * sort, a two-column grid of cards (20 a page), and the empty states. Nearest first by default.
 */
export function ProvidersScreen() {
  const { t, i18n } = useTranslation('customer');
  const { t: tc } = useTranslation('common');
  const locale = isLocale(i18n.language) ? i18n.language : 'en';
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { status } = useAuth();
  const { q, filters } = useProviderSearchState();
  const picked = usePickedAddress();
  const categories = useCategories().data ?? [];
  const areas = useAreas().data ?? [];
  const addressId = picked.address?.id ?? null;
  const search = useProviderSearch(searchQuery(filters, { q, addressId }), { enabled: picked.ready });
  const toggleSaved = useToggleSaved();
  const now = new Date(useNow(false));
  const [sheetOpen, setSheetOpen] = useState(false);
  const [gateFor, setGateFor] = useState<string | null>(null);

  const setFilters = (next: ProviderFilters) => providerSearch.setFilters(next);
  const categoryName = (id: string) => {
    const category = categories.find((c) => c.id === id);
    return category ? localized(category.name, locale) : '';
  };
  const areaName = (id: string) => {
    const area = areas.find((a) => a.id === id);
    return area ? localized(area.name, locale) : '';
  };
  const visibleCategories = categories.filter((c) => !c.hidden);
  const pickedDate = filters.when !== null && LocalDate.safeParse(filters.when).success ? filters.when : null;

  const items = search.data?.pages.flatMap((p) => p.items) ?? [];
  const total = search.data?.pages[0]?.total ?? 0;
  const countLine = q.trim()
    ? t('providers.countFor', { count: total, q: q.trim() })
    : filters.areaIds.length > 0
      ? t('providers.countIn', { count: total, cities: filters.areaIds.map(areaName).join(', ') })
      : addressId
        ? t('providers.countNear', { count: total })
        : t('providers.count', { count: total });
  const showBanner = picked.ready && !addressId && filters.areaIds.length === 0;
  // Nearest has nothing to measure from without an address, so the API lists A–Z (C02 Results – No address or city).
  const sortName = sortOf(filters) === 'relevance' && !addressId ? t('providers.sortAlphabetical') : t(`providers.sorts.${sortOf(filters)}`);
  const addAddress = () => router.push(status === 'signedIn' ? '/add-address' : '/log-in');

  const toggle = (card: Card) => {
    if (status !== 'signedIn') return setGateFor(card.name);
    toggleSaved.mutate({ providerId: card.id, saved: card.saved });
  };

  const header = (
    <View>
      <View style={styles.listHead}>
        <Text variant="label" tone="muted" style={styles.count}>
          {countLine}
        </Text>
        <Text variant="label" tone="muted">
          {t('providers.sortedBy')}{' '}
          <Text variant="label" weight="bold">
            {sortName}
          </Text>
        </Text>
      </View>
      {showBanner && (
        <View style={styles.banner}>
          <LineIcon name="pin" size={18} color={colors.tone.action.text} />
          <View style={styles.bannerText}>
            <Text variant="label" weight="bold">
              {t('providers.banner.title')}
            </Text>
            <Text variant="caption" tone="muted">
              {t('providers.banner.body')}
            </Text>
          </View>
          <Pressable accessibilityRole="button" onPress={addAddress} hitSlop={spacing[2]}>
            <Text variant="label" weight="bold" tone="brand">
              {t('providers.banner.action')}
            </Text>
          </Pressable>
        </View>
      )}
    </View>
  );

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <View style={styles.top}>
        <View style={styles.titleRow}>
          <Text variant="h3" weight="bold" accessibilityRole="header">
            {t('providers.title')}
          </Text>
          <LocationChip />
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={t('providers.openSearch')} onPress={() => router.push('/search')} style={[styles.searchBar, q.trim() !== '' && styles.searchBarFilled]}>
          <Text numberOfLines={1} weight={q.trim() ? 'medium' : 'regular'} style={[styles.searchText, !q.trim() && styles.placeholder]}>
            {q.trim() || t('providers.searchPlaceholder')}
          </Text>
          {q.trim() !== '' && (
            <Pressable accessibilityRole="button" accessibilityLabel={t('providers.clearSearch')} onPress={() => providerSearch.setQuery('')} hitSlop={spacing[2]}>
              <LineIcon name="close" size={16} color={colors.neutral.muted} />
            </Pressable>
          )}
          <View style={[styles.go, q.trim() !== '' && styles.goFilled]}>
            <LineIcon name="search" size={17} color={q.trim() ? colors.neutral.white : colors.grey.placeholder} strokeWidth={2.6} />
          </View>
        </Pressable>
      </View>
      <View style={styles.chipRow}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
          <Chip
            size="sm"
            role="button"
            label={t('providers.filters')}
            accessibilityLabel={filterCount(filters) > 0 ? t('providers.filtersOn', { count: filterCount(filters) }) : t('providers.filters')}
            start={<LineIcon name="filter" size={16} color={colors.brand.primary} strokeWidth={2.2} />}
            badge={filterCount(filters)}
            onPress={() => setSheetOpen(true)}
          />
          {filters.areaIds.map((id) => (
            <RemovableChip key={id} label={areaName(id)} onRemove={() => setFilters(toggleArea(filters, id))} />
          ))}
          {pickedDate && <RemovableChip label={formatDate(pickedDate, locale)} onRemove={() => setFilters(pickWhen(filters, null))} />}
          <Chip size="sm" label={t('providers.all')} selected={filters.categoryId === null} onPress={() => setFilters({ ...filters, categoryId: null })} />
          {visibleCategories.map((c) => (
            <Chip key={c.id} size="sm" label={localized(c.name, locale)} selected={filters.categoryId === c.id} onPress={() => setFilters({ ...filters, categoryId: c.id })} />
          ))}
        </ScrollView>
      </View>
      {search.data && items.length === 0 ? (
        <ScrollView contentContainerStyle={styles.emptyWrap}>
          <Empty q={q.trim()} filtersOn={filterCount(filters) > 0} categories={visibleCategories} locale={locale} />
        </ScrollView>
      ) : search.data ? (
        <FlatList
          data={items}
          keyExtractor={(c) => c.id}
          numColumns={2}
          ListHeaderComponent={header}
          columnWrapperStyle={styles.row}
          contentContainerStyle={styles.grid}
          renderItem={({ item }) => (
            <ProviderCard
              card={item}
              categoryName={categoryName(item.categoryId)}
              whenPicked={filters.when !== null}
              now={now}
              onPress={() => router.push({ pathname: '/provider/[id]', params: { id: item.id } })}
              onToggleSaved={() => toggle(item)}
            />
          )}
          onEndReachedThreshold={0.5}
          onEndReached={() => {
            if (search.hasNextPage && !search.isFetchingNextPage) void search.fetchNextPage();
          }}
          ListFooterComponent={search.isFetchingNextPage ? <ActivityIndicator color={colors.brand.primary} style={styles.more} /> : undefined}
          refreshControl={<RefreshControl refreshing={search.isRefetching && !search.isFetchingNextPage} onRefresh={() => void search.refetch()} colors={[colors.brand.primary]} />}
        />
      ) : search.isError ? (
        <View style={styles.failed}>
          <FormBanner tone="problem" message={t('providers.loadFailed')} />
          <Button label={tc('auth.reset.tryAgain')} onPress={() => void search.refetch()} loading={search.isFetching} />
        </View>
      ) : (
        <Skeleton />
      )}
      <FilterSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        filters={filters}
        onApply={(next) => {
          setFilters(next);
          setSheetOpen(false);
        }}
        q={q}
        address={picked.address ? { id: picked.address.id, label: picked.address.label } : null}
        categories={categories}
        areas={areas}
      />
      <LogInGate open={gateFor !== null} onClose={() => setGateFor(null)} title={t('gate.saveTitle')} body={t('gate.saveBody', { name: gateFor ?? '' })} />
    </View>
  );
}

/** C02 Results – Loading: the count line and four grey cards in the grid's places. */
function Skeleton() {
  const { t } = useTranslation('customer');
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={t('providers.loading')} style={styles.grid}>
      <View style={[styles.bone, styles.boneHead]} />
      {[0, 1].map((r) => (
        <View key={r} style={[styles.row, styles.skeletonRow]}>
          {[0, 1].map((c) => (
            <View key={c} testID="card-skeleton" style={styles.skeletonCard}>
              <View style={styles.skeletonPhoto} />
              <View style={styles.skeletonBody}>
                <View style={[styles.bone, styles.boneName]} />
                <View style={[styles.bone, styles.boneSmall, styles.boneShort]} />
                <View style={[styles.bone, styles.boneSmall, styles.boneMid]} />
                <View style={[styles.bone, styles.bonePrice]} />
              </View>
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

/** A picked city or date in the chip row, with × to take it off. */
function RemovableChip({ label, onRemove }: { label: string; onRemove: () => void }) {
  const { t } = useTranslation('customer');
  return (
    <Chip
      size="sm"
      role="button"
      selected
      label={label}
      accessibilityLabel={t('providers.remove', { name: label })}
      end={<LineIcon name="close" size={14} color={colors.brand.primary} strokeWidth={2.2} />}
      onPress={onRemove}
    />
  );
}

/** No results for the search (tips, categories, Clear search), none matching the filters (Clear filters), or nobody yet. */
function Empty({ q, filtersOn, categories, locale }: { q: string; filtersOn: boolean; categories: Category[]; locale: 'en' }) {
  const { t } = useTranslation('customer');
  const kind = filtersOn ? 'noMatch' : q ? 'noResults' : 'noneYet';
  return (
    <View style={styles.empty}>
      <View style={styles.emptyArt}>
        <LineIcon name="search" size={44} color={colors.brand.primary} strokeWidth={1.8} />
      </View>
      <Text variant="h3" weight="bold" style={styles.center}>
        {kind === 'noResults' ? t('providers.noResults.title', { q }) : t(`providers.${kind}.title`)}
      </Text>
      <Text tone="muted" style={styles.center}>
        {t(`providers.${kind}.body`)}
      </Text>
      {kind === 'noResults' && (
        <>
          <Text variant="label" weight="bold" tone="muted" style={styles.browse}>
            {t('providers.noResults.browse')}
          </Text>
          <View style={styles.emptyChips}>
            {categories.map((c) => (
              <Chip key={c.id} label={localized(c.name, locale)} onPress={() => providerSearch.startFresh({ categoryId: c.id })} />
            ))}
          </View>
        </>
      )}
      {kind !== 'noneYet' && (
        <View style={styles.emptyButton}>
          <Button
            label={t(kind === 'noResults' ? 'providers.noResults.clear' : 'providers.noMatch.clear')}
            size="md"
            onPress={() => (kind === 'noResults' ? providerSearch.setQuery('') : providerSearch.setFilters(NO_FILTERS))}
          />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.neutral.bg },
  top: { backgroundColor: colors.neutral.white, paddingHorizontal: spacing[4], paddingBottom: spacing[1] },
  titleRow: { height: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  searchBar: {
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
    paddingLeft: spacing[4],
    paddingRight: 4,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: colors.neutral.line,
    backgroundColor: colors.neutral.white,
  },
  searchBarFilled: { borderColor: colors.grey.disabled },
  searchText: { flex: 1 },
  placeholder: { color: colors.grey.icon },
  go: { width: 36, height: 36, borderRadius: 9, backgroundColor: colors.grey.fill, alignItems: 'center', justifyContent: 'center' },
  goFilled: { backgroundColor: colors.brand.primary },
  chipRow: { backgroundColor: colors.neutral.white, borderBottomWidth: 1, borderBottomColor: colors.neutral.line },
  chips: { gap: spacing[2], paddingHorizontal: spacing[4], paddingVertical: 9 },
  grid: { padding: spacing[4], gap: spacing[3] },
  row: { gap: spacing[4] },
  listHead: { flexDirection: 'row', alignItems: 'center', gap: spacing[2], marginBottom: spacing[1] },
  count: { flex: 1 },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[3],
    marginTop: spacing[3],
    padding: spacing[3],
    borderRadius: radius.control,
    backgroundColor: colors.tone.action.bg,
    borderWidth: 1,
    borderColor: colors.amber.border,
  },
  bannerText: { flex: 1 },
  more: { marginVertical: spacing[4] },
  // Figma Results – Loading: 96 px photo band, then name, two short lines and the price, all grey/fill bars.
  skeletonRow: { flexDirection: 'row' },
  skeletonCard: { flex: 1, height: 200, backgroundColor: colors.neutral.white, borderRadius: radius.card, borderWidth: 1, borderColor: colors.neutral.line, overflow: 'hidden' },
  skeletonPhoto: { height: 96, backgroundColor: colors.grey.fill },
  skeletonBody: { padding: spacing[3], gap: spacing[2] },
  bone: { height: 12, borderRadius: 6, backgroundColor: colors.grey.fill },
  boneHead: { width: 150, marginBottom: spacing[1] },
  boneName: { width: '70%' },
  boneSmall: { height: 10, borderRadius: 5 },
  boneShort: { width: '35%' },
  boneMid: { width: '50%' },
  bonePrice: { width: '60%', marginTop: spacing[1] },
  failed: { padding: spacing[5], gap: spacing[3] },
  emptyWrap: { flexGrow: 1 },
  empty: { alignItems: 'center', paddingHorizontal: spacing[6], paddingTop: spacing[8], paddingBottom: spacing[8], gap: spacing[2] },
  emptyArt: { width: 112, height: 112, borderRadius: radius.full, backgroundColor: colors.brand.primaryLight, alignItems: 'center', justifyContent: 'center', marginBottom: spacing[4] },
  center: { textAlign: 'center' },
  browse: { marginTop: spacing[5] },
  emptyChips: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: spacing[2] },
  emptyButton: { marginTop: spacing[5], alignSelf: 'stretch', paddingHorizontal: spacing[8] },
});
