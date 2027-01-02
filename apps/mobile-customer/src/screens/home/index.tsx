import { localized } from '@sernus/contracts';
import { isLocale } from '@sernus/i18n';
import { useAuth } from '@sernus/mobile-core';
import { Skeleton, SkeletonText, Text, useShowSkeleton } from '@sernus/mobile-ui';
import { colors, radius, spacing } from '@sernus/ui-tokens';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { categoryIcon, DuoIcon } from '@/components/duo-icon';
import { LineIcon } from '@/components/line-icon';
import { LocationChip } from '@/components/location-chip';
import { LogInGate } from '@/components/log-in-gate';
import { LogInPill } from '@/components/log-in-pill';
import { ProfileButton } from '@/components/profile-button';
import { ProviderCard, ProviderCardSkeleton } from '@/components/provider-card';
import { SernusLogo } from '@/components/sernus-logo';
import { usePaymentScreen } from '@/hooks/use-booking';
import { useActiveBooking, useBellCount } from '@/hooks/use-home';
import { useNow } from '@/hooks/use-now';
import { useCategories, usePickedAddress, useProviderSearch, useReviewHighlights, useToggleSaved } from '@/hooks/use-providers';
import { useSession } from '@/hooks/use-session';
import { deviceTimeZone } from '@/utils/clock';
import { firstName, greetingOf, localHour } from '@/utils/home-rules';
import { providerSearch } from '@/utils/provider-search-store';

import { ActiveBookingCard, ActiveBookingCardSkeleton } from './active-booking-card';
import { CustomersSay } from './customers-say';
import { HowItWorks } from './how-it-works';

/** Featured providers: the two top-rated near the picked address (owner decided 2026-12-26). */
const FEATURED = 2;

/**
 * C01 Home: header (logo, location, bell and avatar or Log in), the hero with the greeting and
 * search bar, category tiles, the active booking, featured providers and How it works. "What
 * customers say" waits for real reviews and the provider banner for a provider sign-up (owner
 * decided 2026-12-26).
 */
export function HomeScreen() {
  const { t, i18n } = useTranslation('customer');
  const locale = isLocale(i18n.language) ? i18n.language : 'en';
  const router = useRouter();
  const insets = useSafeAreaInsets();
  // Past 130% text a long category name ("Event Organizer") no longer fits a quarter-width tile.
  const threeAcross = useWindowDimensions().fontScale > 1.3;
  const { status } = useAuth();
  const signedIn = status === 'signedIn';
  const session = useSession();
  const picked = usePickedAddress();
  const categoryList = useCategories();
  const categories = categoryList.data ?? [];
  const active = useActiveBooking({ enabled: signedIn });
  // A booking to pay shows what is due and Pay (1 Jan 2027): its payment screen says how much and whether paying is open.
  const toPay = active.data?.status === 'finished' || active.data?.status === 'deposit_due';
  const activePay = usePaymentScreen(active.data?.id ?? '', { enabled: signedIn && toPay });
  const due = toPay && activePay.data?.canPay ? { amount: activePay.data.amount, deposit: activePay.data.purpose === 'deposit' } : null;
  const bellCount = useBellCount({ enabled: signedIn });
  const highlights = useReviewHighlights();
  const featured = useProviderSearch({ sort: 'rating', ...(picked.address && { addressId: picked.address.id }) }, { enabled: picked.ready });
  const toggleSaved = useToggleSaved();
  const now = new Date(useNow(false));
  const [gateFor, setGateFor] = useState<string | null>(null);

  const name = firstName(session.data?.name ?? '');
  const greeting = greetingOf(localHour(now, deviceTimeZone()));
  const visibleCategories = categories.filter((c) => !c.hidden);
  const categoryName = (id: string) => {
    const category = categories.find((c) => c.id === id);
    return category ? localized(category.name, locale) : '';
  };
  const cards = (featured.data?.pages[0]?.items ?? []).slice(0, FEATURED);
  // Sections still loading show their skeleton once the load passes 300 ms; each swaps in when it lands.
  const loadingCategories = categoryList.isPending;
  const loadingActive = signedIn && active.isPending;
  const loadingFeatured = !featured.data && !featured.isError;
  const skeleton = useShowSkeleton(loadingCategories || loadingActive || loadingFeatured);

  const openProviders = (start: Parameters<typeof providerSearch.startFresh>[0]) => {
    providerSearch.startFresh(start);
    router.navigate('/providers');
  };

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <SernusLogo />
        <View style={styles.headerEnd}>
          <LocationChip />
          {signedIn ? (
            <>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={bellCount > 0 ? t('home.notificationsUnread', { count: bellCount }) : t('home.notifications')}
                onPress={() => router.push('/notifications')}
                hitSlop={spacing[1]}
                style={styles.bell}
              >
                <LineIcon name="bell" size={17} color={colors.neutral.ink} />
                {bellCount > 0 && <View style={styles.unread} />}
              </Pressable>
              <ProfileButton />
            </>
          ) : (
            <LogInPill />
          )}
        </View>
      </View>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.hero}>
          <Text variant="label" weight="semibold" style={styles.greeting}>
            {!signedIn ? t('home.welcome') : name ? t(`home.greeting.${greeting}`, { name }) : t(`home.greetingNoName.${greeting}`)}
          </Text>
          <Text variant="h2" weight="bold" style={styles.heroTitle}>
            {signedIn ? t('home.title') : t('home.guestTitle')}
          </Text>
          <Pressable accessibilityRole="button" accessibilityLabel={t('home.search')} onPress={() => router.push('/search')} style={styles.searchBar}>
            <LineIcon name="search" size={18} color={colors.neutral.muted} />
            <Text numberOfLines={1} style={styles.placeholder}>
              {t('home.search')}
            </Text>
          </Pressable>
        </View>

        {skeleton && loadingCategories && (
          <Skeleton style={styles.section}>
            <SkeletonText variant="title" width={143} />
            <View style={styles.tiles}>
              {[17, 32, 48, 54].map((width, i) => (
                <View key={i} style={[styles.tile, threeAcross && styles.tileWide]}>
                  <View style={styles.iconSpace} />
                  <SkeletonText variant="caption" width={width} />
                </View>
              ))}
            </View>
          </Skeleton>
        )}

        {visibleCategories.length > 0 && (
          <View style={styles.section}>
            <Text variant="title" weight="bold" accessibilityRole="header">
              {t('home.categories')}
            </Text>
            <View style={styles.tiles}>
              {visibleCategories.map((c) => (
                <Pressable key={c.id} accessibilityRole="button" accessibilityLabel={localized(c.name, locale)} onPress={() => openProviders({ categoryId: c.id })} style={[styles.tile, threeAcross && styles.tileWide]}>
                  <DuoIcon name={categoryIcon(c.slug)} size={40} />
                  <Text variant="caption" weight="semibold" numberOfLines={2} style={styles.tileLabel}>
                    {localized(c.name, locale)}
                  </Text>
                </Pressable>
              ))}
            </View>
          </View>
        )}

        {skeleton && loadingActive && (
          <Skeleton style={styles.section}>
            <SkeletonHead title={153} link={72} />
            <ActiveBookingCardSkeleton />
          </Skeleton>
        )}

        {signedIn && active.data && (
          <View style={styles.section}>
            <SectionHead title={t('home.active.title')} link={t('home.active.all')} onLink={() => router.navigate('/bookings')} />
            <ActiveBookingCard
              booking={active.data}
              due={due}
              onPay={() => router.push({ pathname: '/pay/[id]', params: { id: active.data.id } })}
              onPress={() => router.push({ pathname: active.data.type === 'standard' ? '/booking/[id]' : '/quote/[id]', params: { id: active.data.id } })}
            />
          </View>
        )}

        {skeleton && loadingFeatured && (
          <Skeleton style={styles.section}>
            <SkeletonHead title={146} link={38} />
            <View style={styles.featured}>
              <ProviderCardSkeleton />
              <ProviderCardSkeleton />
            </View>
          </Skeleton>
        )}

        {cards.length > 0 && (
          <View style={styles.section}>
            <SectionHead title={t('home.featured.title')} link={t('home.featured.seeAll')} onLink={() => openProviders({ categoryId: null, sort: 'rating' })} />
            <View style={styles.featured}>
              {cards.map((card) => (
                <ProviderCard
                  key={card.id}
                  card={card}
                  categoryName={categoryName(card.categoryId)}
                  whenPicked={false}
                  now={now}
                  onPress={() => router.push({ pathname: '/provider/[id]', params: { id: card.id } })}
                  onToggleSaved={() => (signedIn ? toggleSaved.mutate({ providerId: card.id, saved: card.saved }) : setGateFor(card.name))}
                />
              ))}
              {cards.length === 1 && <View style={styles.spacer} />}
            </View>
          </View>
        )}

        <HowItWorks />
        {highlights.data && highlights.data.items.length > 0 && <CustomersSay reviews={highlights.data.items} />}
      </ScrollView>
      <LogInGate open={gateFor !== null} onClose={() => setGateFor(null)} title={t('gate.saveTitle')} body={t('gate.saveBody', { name: gateFor ?? '' })} />
    </View>
  );
}

/** A section's title and link while it loads. */
function SkeletonHead({ title, link }: { title: number; link: number }) {
  return (
    <View style={styles.sectionHead}>
      <SkeletonText variant="title" width={title} />
      <SkeletonText variant="label" width={link} />
    </View>
  );
}

function SectionHead({ title, link, onLink }: { title: string; link: string; onLink: () => void }) {
  return (
    <View style={styles.sectionHead}>
      <Text variant="title" weight="bold" accessibilityRole="header">
        {title}
      </Text>
      <Pressable accessibilityRole="button" onPress={onLink} hitSlop={spacing[2]}>
        <Text variant="label" weight="semibold" tone="brand">
          {link}
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.neutral.bg },
  header: {
    height: 56,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: spacing[4],
    backgroundColor: colors.neutral.white,
    borderBottomWidth: 1,
    borderBottomColor: colors.neutral.line,
  },
  headerEnd: { flexDirection: 'row', alignItems: 'center', gap: spacing[2], flexShrink: 1 },
  bell: {
    width: 36,
    height: 36,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.neutral.line,
    backgroundColor: colors.neutral.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unread: { position: 'absolute', top: 7, right: 8, width: 8, height: 8, borderRadius: 4, borderWidth: 1.5, borderColor: colors.neutral.bg, backgroundColor: colors.red.solid },
  content: { paddingBottom: spacing[8] },
  hero: { backgroundColor: colors.brand.primary, paddingHorizontal: spacing[4], paddingTop: spacing[5], paddingBottom: spacing[4], gap: spacing[1] },
  greeting: { color: colors.brand.primaryLight },
  heroTitle: { color: colors.neutral.white, marginBottom: spacing[3] },
  searchBar: {
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[3],
    paddingHorizontal: spacing[4],
    borderRadius: radius.control,
    borderWidth: 1,
    borderColor: colors.neutral.line,
    backgroundColor: colors.neutral.white,
  },
  placeholder: { flex: 1, color: colors.grey.icon },
  section: { paddingHorizontal: spacing[4], paddingTop: spacing[6], gap: spacing[3] },
  sectionHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[2] + 2 },
  tile: {
    width: '22.5%',
    minHeight: 84,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing[1],
    paddingVertical: spacing[2],
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.neutral.line,
    backgroundColor: colors.neutral.white,
  },
  tileWide: { width: '31%' },
  tileLabel: { textAlign: 'center' },
  // The category icon is left out of the skeleton; its room stays.
  iconSpace: { height: 40 },
  featured: { flexDirection: 'row', gap: spacing[4] },
  spacer: { flex: 1 },
});
