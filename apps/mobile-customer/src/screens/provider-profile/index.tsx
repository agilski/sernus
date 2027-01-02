import { localized, type OngoingService, type PublicListing, type PublicProviderProfile } from '@sernus/contracts';
import { formatDate, formatDateTime, isLocale, type Locale } from '@sernus/i18n';
import { useAuth } from '@sernus/mobile-core';
import { Button, FormBanner, Skeleton, SkeletonBlock, SkeletonText, Text, useShowSkeleton } from '@sernus/mobile-ui';
import { colors, radius, spacing } from '@sernus/ui-tokens';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { ScrollView, Share, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { LogInGate } from '@/components/log-in-gate';
import { useNow } from '@/hooks/use-now';
import { useAreas, useCategories, usePickedAddress, useProviderProfile, useToggleSaved } from '@/hooks/use-providers';
import { useStartChat } from '@/hooks/use-start-chat';
import { ApiRequestError } from '@/utils/api-error';
import { footerMode, mainAction, servedCityNames } from '@/utils/profile-rules';

import { AboutCard } from './about-card';
import { ProfileFooter } from './profile-footer';
import { ProfileBackButton, ProfileHeader, ProfileHeaderSkeleton } from './profile-header';
import { ReviewsCard } from './reviews-card';
import { ScheduleSheet } from './schedule-sheet';
import { ServicesCard } from './services-card';

/** The public provider page a share links to (it answers once the web profile is built). */
const PROVIDER_PAGE = 'https://sernus.com/providers/';

/** The calendar date (YYYY-MM-DD) of an instant on a clock. */
const dayOn = (at: Date, timeZone: string) => new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);

/** "AC cleaning · Fri 14 Nov, 10:30" (the banner) or "AC cleaning · Fri 14 Nov" (the footer); a quote shows its status. */
function ongoingLine(ongoing: OngoingService, withTime: boolean, t: TFunction<'customer'>, tc: TFunction<'common'>, locale: Locale, timeZone: string) {
  const when =
    ongoing.type === 'quote'
      ? tc(`bookingStatus.${ongoing.status}`)
      : withTime && !ongoing.allDay
        ? formatDateTime(ongoing.scheduledAt, locale, timeZone)
        : formatDate(dayOn(new Date(ongoing.scheduledAt), timeZone), locale);
  return t('providerProfile.ongoingLine', { service: ongoing.serviceTitle, when });
}

/**
 * C02 Provider Profile: the photo carousel and identity, the ongoing service banner, About (with
 * Specialties, Provider details and Warranty), Services and Reviews, then the footer. Request a quote, a
 * quote service and the custom quote link open the quote request (15.9); View quote opens a request's
 * detail, and Coming soon for later quote statuses until they're built; Book now and Book now service rows
 * open the booking form (15.3); Ask a question and Chat open the chat (15.6).
 */
export function ProviderProfileScreen({ id }: { id: string }) {
  const { t, i18n } = useTranslation('customer');
  const { t: tc } = useTranslation('common');
  const locale = isLocale(i18n.language) ? i18n.language : 'en';
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { status } = useAuth();
  const picked = usePickedAddress();
  const profile = useProviderProfile(id, picked.address?.id ?? null, { enabled: picked.ready });
  const categories = useCategories().data ?? [];
  const areas = useAreas().data ?? [];
  const toggleSaved = useToggleSaved();
  const now = new Date(useNow(false));
  const [hoursOpen, setHoursOpen] = useState(false);
  const [gate, setGate] = useState<'save' | 'book' | 'chat' | 'quote' | null>(null);
  const chat = useStartChat();

  const soon = () => router.push('/coming-soon');
  // First load, or loading again after Try again on a failed one: a skeleton once past 300 ms.
  const skeleton = useShowSkeleton(!profile.data && !(profile.isError && !profile.isFetching));

  if (!profile.data) {
    const notFound = profile.error instanceof ApiRequestError && profile.error.status === 404;
    if (!(profile.isError && !profile.isFetching)) {
      return (
        <View style={styles.screen}>
          {skeleton && (
            <Skeleton>
              <ProfileHeaderSkeleton />
              <View style={styles.cards}>
                <AboutSkeleton />
              </View>
            </Skeleton>
          )}
          <ProfileBackButton onBack={() => router.back()} />
        </View>
      );
    }
    return (
      <View style={[styles.screen, styles.center, { paddingTop: insets.top }]}>
        <View style={styles.problem}>
          <FormBanner tone="problem" message={notFound ? t('providerProfile.notFound') : t('providerProfile.loadFailed')} />
          {notFound ? (
            <Button variant="secondary" label={t('providerProfile.back')} onPress={() => router.back()} />
          ) : (
            <Button variant="secondary" label={t('providerProfile.tryAgain')} onPress={() => void profile.refetch()} />
          )}
        </View>
      </View>
    );
  }

  const p: PublicProviderProfile = profile.data;
  const category = categories.find((c) => c.id === p.categoryId);
  const cities = servedCityNames(p.areaIds, areas, locale);
  const homeArea = areas.find((a) => a.id === p.cityAreaId);
  const city = homeArea ? localized(homeArea.name, locale) : null;
  const mode = footerMode(p);
  const addressName = picked.address?.label ?? '';

  // Book now (C03); guests get the log in gate first.
  const book = (serviceId?: string) => {
    if (status !== 'signedIn') return setGate('book');
    router.push({ pathname: '/book/[id]', params: serviceId ? { id: p.id, serviceId } : { id: p.id } });
  };
  const openGallery = () => router.push({ pathname: '/provider/[id]/gallery', params: { id: p.id } });
  // Request a quote (C06, 15.9); guests get the log in gate first.
  const requestQuote = (serviceId?: string) => {
    if (status !== 'signedIn') return setGate('quote');
    router.push({ pathname: '/request-quote/[id]', params: serviceId ? { id: p.id, serviceId } : { id: p.id } });
  };
  // Quote screens after the request come with the rest of 15.9.
  const openQuote = (ongoing: NonNullable<PublicProviderProfile['ongoing']>) =>
    ongoing.status === 'quote_requested' ? router.push({ pathname: '/quote/[id]', params: { id: ongoing.bookingId } }) : soon();
  const openService = (service: PublicListing) => {
    if (mode !== 'book') return;
    if (service.serviceType === 'quote') requestQuote(service.id);
    else book(service.id);
  };

  // Owner decided 2027-02-13: share the provider's sernus.com page.
  const share = () => void Share.share({ message: t('providerProfile.shareMessage', { name: p.name, url: `${PROVIDER_PAGE}${p.id}` }) });

  // Ask a question and Chat (15.6); guests get the log in gate first.
  const ask = () => {
    if (status !== 'signedIn') return setGate('chat');
    chat.start(p.id);
  };

  const toggleSave = () => {
    if (status !== 'signedIn') return setGate('save');
    toggleSaved.mutate({ providerId: p.id, saved: p.saved });
  };

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <ProfileHeader
          profile={p}
          city={city}
          outOfAreaAddress={mode === 'outOfArea' ? addressName : null}
          locale={locale}
          now={now}
          onBack={() => router.back()}
          onShare={share}
          onToggleSaved={toggleSave}
          onOpenHours={() => setHoursOpen(true)}
          onOpenGallery={openGallery}
        />
        <View style={styles.cards}>
          {chat.failed && <FormBanner tone="problem" message={t('chat.thread.errors.openFailed')} />}
          {p.ongoing ? (
            <View style={styles.ongoing}>
              <View style={styles.mark} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                <Text variant="button" weight="bold" style={styles.markText}>
                  !
                </Text>
              </View>
              <View style={styles.ongoingText}>
                <Text variant="button" weight="bold" accessibilityRole="header">
                  {t('providerProfile.ongoingTitle')}
                </Text>
                <Text variant="label" weight="medium" tone="muted">
                  {ongoingLine(p.ongoing, true, t, tc, locale, p.timeZone)}
                </Text>
                <Text variant="label" style={styles.ongoingBody}>
                  {t('providerProfile.ongoingBody', { provider: p.name })}
                </Text>
              </View>
            </View>
          ) : null}
          <AboutCard profile={p} cities={cities} doerTitle={category?.doerTitle ?? 'technician'} locale={locale} />
          <ServicesCard services={p.services} onOpenService={openService} onCustomQuote={() => (mode === 'book' ? requestQuote() : undefined)} />
          {p.rating.count > 0 ? (
            <ReviewsCard providerId={p.id} provider={p.name} count={p.rating.count} now={now} onSeeAll={() => router.push({ pathname: '/provider/[id]/reviews', params: { id: p.id } })} />
          ) : null}
        </View>
      </ScrollView>
      <ProfileFooter
        mode={mode}
        main={mainAction(p)}
        ongoing={p.ongoing}
        ongoingLine={p.ongoing ? ongoingLine(p.ongoing, false, t, tc, locale, p.timeZone) : null}
        outOfAreaLine={mode === 'outOfArea' ? t('providerProfile.outOfArea', { provider: p.name, address: addressName }) : null}
        onMain={() => (mainAction(p) === 'book' ? book() : requestQuote())}
        onAsk={ask}
        onViewOngoing={() => {
          if (!p.ongoing) return;
          if (p.ongoing.type === 'standard') router.push({ pathname: '/booking/[id]', params: { id: p.ongoing.bookingId } });
          else openQuote(p.ongoing);
        }}
      />
      <ScheduleSheet
        open={hoursOpen}
        onClose={() => setHoursOpen(false)}
        providerId={p.id}
        today={dayOn(now, p.timeZone)}
        locale={locale}
        onBook={
          mode === 'book' && mainAction(p) === 'book'
            ? () => {
                setHoursOpen(false);
                book();
              }
            : null
        }
      />
      <LogInGate
        open={gate !== null}
        onClose={() => setGate(null)}
        title={t(`gate.${gate ?? 'save'}Title`)}
        body={t(`gate.${gate ?? 'save'}Body`, { name: p.name })}
      />
    </View>
  );
}

/** The About card while the profile loads: title, five lines of text, then Specialties' chips (C02 Provider Profile / Loading). */
function AboutSkeleton() {
  return (
    <View style={styles.aboutSkeleton}>
      <SkeletonText variant="bodyLg" width={45} />
      {[230, 230, 230, 230, 223].map((width, i) => (
        <SkeletonText key={i} variant="button" width={width} />
      ))}
      <SkeletonText variant="label" width={65} style={styles.skeletonGap} />
      <View style={styles.chips}>
        {[117, 94, 86, 117].map((width, i) => (
          <SkeletonBlock key={i} width={width} height={32} radius={16} />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.neutral.bg },
  center: { alignItems: 'center', justifyContent: 'center' },
  problem: { alignSelf: 'stretch', padding: spacing[4], gap: spacing[3] },
  scroll: { paddingBottom: spacing[6] },
  aboutSkeleton: { backgroundColor: colors.neutral.white, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.neutral.line, padding: spacing[4], gap: spacing[2] },
  skeletonGap: { marginTop: spacing[3] },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[2] },
  cards: { padding: spacing[4], gap: spacing[3] },
  ongoing: { flexDirection: 'row', gap: spacing[3], backgroundColor: colors.tone.action.bg, borderWidth: 1, borderColor: colors.amber.border, borderRadius: radius.lg, padding: spacing[4] },
  mark: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.tone.action.bg },
  markText: { color: colors.tone.action.text },
  ongoingText: { flex: 1, gap: 2 },
  ongoingBody: { marginTop: spacing[2] },
});
