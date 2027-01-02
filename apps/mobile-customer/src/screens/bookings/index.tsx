import { useAuth } from '@sernus/mobile-core';
import type { BookingTab, CustomerBookingCard, CustomerBookingsQuery } from '@sernus/contracts';
import { formatMonth, isLocale } from '@sernus/i18n';
import { Button, Skeleton, Text, useShowSkeleton } from '@sernus/mobile-ui';
import { colors, spacing } from '@sernus/ui-tokens';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, RefreshControl, SectionList, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Chip } from '@/components/chip';
import { LineIcon } from '@/components/line-icon';
import { LogInPill } from '@/components/log-in-pill';
import { ProfileButton } from '@/components/profile-button';
import { useBookingCounts, useBookingList } from '@/hooks/use-bookings';
import { useNow } from '@/hooks/use-now';
import { monthSections, pastActions } from '@/utils/booking-list';
import { deviceTimeZone } from '@/utils/clock';

import { BookingCard, BookingCardSkeleton, type BookingCardBars } from './booking-card';
import { useClearBookingsDot } from './use-clear-dot';

type Filter = CustomerBookingsQuery['filter'];
const TABS: BookingTab[] = ['active', 'payment_due', 'past'];
const FILTERS: Filter[] = ['all', 'completed', 'cancelled'];

/** C04 My Bookings; guests get the way in instead (C04 My Bookings / Guest). */
export function BookingsScreen() {
  const { status } = useAuth();
  if (status === 'signedIn') return <MyBookings />;
  return <GuestBookings />;
}

/** No tabs and no API calls: a calendar, why to log in, Log in and Create an account; Log in in the header too. */
function GuestBookings() {
  const { t } = useTranslation('customer');
  const insets = useSafeAreaInsets();
  const router = useRouter();
  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <View style={[styles.top, styles.guestTop]}>
        <View style={styles.titleRow}>
          <Text variant="h3" weight="bold" accessibilityRole="header">
            {t('bookings.title')}
          </Text>
          <LogInPill />
        </View>
      </View>
      <View style={styles.guest}>
        <View style={styles.guestArt} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <LineIcon name="calendar" size={48} color={colors.brand.primary} strokeWidth={1.8} />
        </View>
        <Text variant="h3" weight="bold" style={styles.center}>
          {t('bookings.guest.title')}
        </Text>
        <Text tone="muted" style={styles.center}>
          {t('bookings.guest.body')}
        </Text>
        <View style={styles.guestButton}>
          <Button label={t('bookings.guest.logIn')} onPress={() => router.push('/log-in')} />
        </View>
        <Pressable accessibilityRole="button" onPress={() => router.push('/sign-up')} hitSlop={spacing[2]}>
          <Text weight="bold" tone="brand">
            {t('bookings.guest.createAccount')}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

function MyBookings() {
  const { t, i18n } = useTranslation('customer');
  const locale = isLocale(i18n.language) ? i18n.language : 'en';
  const zone = deviceTimeZone();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [tab, setTab] = useState<BookingTab>('active');
  const [filter, setFilter] = useState<Filter>('all');
  const list = useBookingList(tab, tab === 'past' ? filter : 'all');
  // First load, or loading again after Try again on a failed one.
  const loading = list.isPending || (list.isError && list.isFetching);
  const skeleton = useShowSkeleton(loading);
  useClearBookingsDot();
  const counts = useBookingCounts();
  const now = useNow(false);

  // No sections at all when empty, so the list shows its empty state.
  const sections = tab === 'past' ? monthSections(list.items, zone) : list.items.length > 0 ? [{ month: '', data: list.items }] : [];

  // Quote screens after the request come with the rest of 15.9.
  const open = (card: CustomerBookingCard) => {
    if (card.type === 'standard') router.push({ pathname: '/booking/[id]', params: { id: card.id } });
    else if (card.status === 'quote_requested') router.push({ pathname: '/quote/[id]', params: { id: card.id } });
    else router.push('/coming-soon');
  };
  const again = (card: CustomerBookingCard) => {
    const { again: next } = pastActions(card, now);
    if (next === 'book' && card.service.id) router.push({ pathname: '/book/[id]', params: { id: card.provider.orgId, serviceId: card.service.id } });
    else if (next === 'request') router.push({ pathname: '/request-quote/[id]', params: card.service.id ? { id: card.provider.orgId, serviceId: card.service.id } : { id: card.provider.orgId } });
  };
  const refresh = () => {
    void list.refetch();
    void counts.refetch();
  };

  const pastHead =
    tab === 'past' ? (
      <View style={styles.pastHead}>
        <View accessibilityRole="radiogroup" style={styles.chips}>
          {FILTERS.map((f) => {
            const count = counts.data?.past[f];
            const label = t(`bookings.filters.${f}`);
            return <Chip key={f} label={count === undefined ? label : t('bookings.filterCount', { label, count })} selected={filter === f} onPress={() => setFilter(f)} />;
          })}
        </View>
        {filter === 'cancelled' && (
          <Text variant="label" tone="muted">
            {t('bookings.cancelledNote')}
          </Text>
        )}
      </View>
    ) : undefined;

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <View style={styles.top}>
        <View style={styles.titleRow}>
          <Text variant="h3" weight="bold" accessibilityRole="header">
            {t('bookings.title')}
          </Text>
          <ProfileButton />
        </View>
        <View accessibilityRole="tablist" style={styles.tabs}>
          {TABS.map((key) => {
            const selected = tab === key;
            return (
              <Pressable key={key} accessibilityRole="tab" accessibilityState={{ selected }} onPress={() => setTab(key)} style={styles.tab}>
                <View style={styles.tabLabel}>
                  <Text variant="button" weight={selected ? 'bold' : 'medium'} style={{ color: selected ? colors.brand.primary : colors.neutral.muted }}>
                    {t(`bookings.tabs.${key}`)}
                  </Text>
                  {key === 'payment_due' && (counts.data?.paymentDue ?? 0) > 0 && <View accessible accessibilityLabel={t('bookings.paymentDueDot')} style={styles.dot} />}
                </View>
                <View style={[styles.underline, selected && styles.underlineOn]} />
              </Pressable>
            );
          })}
        </View>
      </View>
      <SectionList
        sections={list.isSuccess ? sections : []}
        keyExtractor={(card) => card.id}
        stickySectionHeadersEnabled={false}
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + spacing[6] }]}
        ListHeaderComponent={pastHead}
        renderSectionHeader={({ section }) =>
          section.month ? (
            <Text variant="label" weight="bold" tone="muted" style={styles.month}>
              {formatMonth(section.month, locale)}
            </Text>
          ) : null
        }
        renderItem={({ item }) => (
          <View style={styles.item}>
            <BookingCard card={item} now={now} locale={locale} zone={zone} onOpen={() => open(item)} onReview={() => router.push({ pathname: '/review/[id]', params: { id: item.id } })} onAgain={() => again(item)} />
          </View>
        )}
        ListEmptyComponent={
          loading ? (
            skeleton ? (
              <Skeleton>
                {SKELETON_CARDS.map((bars, i) => (
                  <View key={i} style={styles.item}>
                    <BookingCardSkeleton bars={bars} />
                  </View>
                ))}
              </Skeleton>
            ) : undefined
          ) : list.isError ? (
            <View style={styles.empty}>
              <Text tone="muted" style={styles.center}>
                {t('bookings.loadFailed')}
              </Text>
              <View style={styles.emptyButton}>
                <Button size="md" label={t('bookings.tryAgain')} onPress={() => void list.refetch()} />
              </View>
            </View>
          ) : (
            <Empty tab={tab} filter={filter} onFind={() => router.navigate('/providers')} />
          )
        }
        ListFooterComponent={list.isFetchingNextPage ? <ActivityIndicator accessibilityLabel={t('bookings.loadingMore')} color={colors.brand.primary} style={styles.more} /> : undefined}
        onEndReached={() => {
          if (list.hasNextPage && !list.isFetchingNextPage) void list.fetchNextPage();
        }}
        onEndReachedThreshold={0.5}
        refreshControl={<RefreshControl refreshing={list.isRefetching && !list.isFetchingNextPage} onRefresh={refresh} colors={[colors.brand.primary]} />}
      />
    </View>
  );
}

/** The three placeholder cards' bar widths (C04 My Bookings / Loading). */
const SKELETON_CARDS: BookingCardBars[] = [
  { status: 69, title: 78, provider: 92, time: 79, price: 82, line: 230 },
  { status: 83, title: 108, provider: 128, time: 45, price: 99, line: 230 },
  { status: 65, title: 89, provider: 112, time: 80, price: 82, line: 134 },
];

/** Each tab's empty state (C04 Active – Empty, Past – Empty; Payment due follows Active's layout). */
function Empty({ tab, filter, onFind }: { tab: BookingTab; filter: Filter; onFind: () => void }) {
  const { t } = useTranslation('customer');
  const kind = tab === 'past' && filter !== 'all' ? 'pastFiltered' : tab;
  return (
    <View style={styles.empty}>
      <View style={styles.emptyArt}>
        <LineIcon name="calendar" size={44} color={colors.brand.primary} strokeWidth={1.8} />
      </View>
      <Text variant="h3" weight="bold" style={styles.center}>
        {t(`bookings.empty.${kind}.title`)}
      </Text>
      <Text tone="muted" style={styles.center}>
        {t(`bookings.empty.${kind}.body`)}
      </Text>
      {(kind === 'active' || kind === 'past') && (
        <View style={styles.emptyButton}>
          <Button size="md" label={t('bookings.empty.findProvider')} onPress={onFind} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.neutral.bg },
  top: { backgroundColor: colors.neutral.white, borderBottomWidth: 1, borderBottomColor: colors.neutral.line },
  titleRow: { height: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingLeft: spacing[4] },
  tabs: { flexDirection: 'row', gap: spacing[6], paddingHorizontal: spacing[4] },
  tab: { paddingTop: spacing[3] },
  tabLabel: { flexDirection: 'row', alignItems: 'flex-start', gap: 2 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.red.solid, marginTop: 1 },
  underline: { height: 3, borderRadius: 2, marginTop: spacing[2] + 2 },
  underlineOn: { backgroundColor: colors.brand.primary },
  content: { padding: spacing[4], flexGrow: 1 },
  pastHead: { gap: spacing[3], marginBottom: spacing[2] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[2] },
  month: { marginTop: spacing[3], marginBottom: spacing[2] },
  item: { marginBottom: spacing[3] },
  more: { marginVertical: spacing[4] },
  empty: { alignItems: 'center', gap: spacing[2], paddingTop: spacing[12], paddingHorizontal: spacing[4] },
  emptyArt: { width: 112, height: 112, borderRadius: 56, backgroundColor: colors.brand.primaryLight, alignItems: 'center', justifyContent: 'center', marginBottom: spacing[4] },
  center: { textAlign: 'center' },
  // Figma C04 My Bookings / Guest: no line under the bar, a 112 px Eggshell circle, a 200 px Log in button.
  guestTop: { borderBottomWidth: 0, paddingRight: spacing[4] },
  guest: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing[8], gap: spacing[2] },
  guestArt: { width: 112, height: 112, borderRadius: 56, backgroundColor: colors.brand.primaryLight, alignItems: 'center', justifyContent: 'center', marginBottom: spacing[4] },
  guestButton: { width: 200, marginTop: spacing[5], marginBottom: spacing[3] },
  emptyButton: { marginTop: spacing[4], minWidth: 200 },
});
