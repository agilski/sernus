import type { BookedService, BookingAddress } from '@sernus/contracts';
import { formatTimeRange, isLocale, type Locale } from '@sernus/i18n';
import { Button, Text, useReducedMotion } from '@sernus/mobile-ui';
import { colors, formatRupiah, radius, spacing } from '@sernus/ui-tokens';
import { useRouter } from 'expo-router';
import LottieView from 'lottie-react-native';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeInUp } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar } from '@/components/avatar';
import { useBooking, useCreatedBooking } from '@/hooks/use-booking';
import { deviceTimeZone } from '@/utils/clock';

import bookingSentIcon from '../../../assets/lottie/booking-sent.json';
import { dateOn, fullDate } from '../book/dates';

const HOUR_MS = 3_600_000;

/** What the card shows, from Submit's answer or, after a restart, the booking itself. */
interface SentView {
  providerName: string;
  referenceNo: string;
  startsAt: string;
  endsAt: string;
  allDay: boolean;
  address: BookingAddress;
  services: BookedService[];
  total: number;
}

/** design.md → Booking sent motion: after the icon, each block rises 8 px and fades in, 70 ms apart. */
const rise = (step: number) =>
  FadeInUp.duration(220)
    .delay(500 + step * 70)
    .withInitialValues({ opacity: 0, transform: [{ translateY: 8 }] });

/**
 * C03 Booking / Confirmation (Booking sent): the provider still has to confirm, so it waits; the
 * booking's card (layout A) with its reference; View my bookings and Back to home. The icon is the
 * Lottie file, played once (its last frame with Reduce motion).
 */
export function BookingSentScreen({ id }: { id: string }) {
  const { t, i18n } = useTranslation('customer');
  const locale = isLocale(i18n.language) ? i18n.language : 'en';
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const created = useCreatedBooking(id);
  const detail = useBooking(id, { enabled: !created });

  const view: SentView | null = created
    ? { ...created.booking, providerName: created.providerName }
    : detail.data
      ? { ...detail.data, providerName: detail.data.provider.name ?? '' }
      : null;

  const zone = deviceTimeZone();

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <View style={styles.bar}>
        <Text variant="title" weight="bold" accessibilityRole="header">
          {t('booking.sent.title')}
        </Text>
      </View>
      {!view ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.brand.primary} />
        </View>
      ) : (
        <ScrollView contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + spacing[6] }]}>
          <View style={styles.icon} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <LottieView source={bookingSentIcon} autoPlay={!reduced} loop={false} progress={reduced ? 1 : undefined} style={styles.lottie} />
          </View>
          <Block step={0}>
            <Text variant="h2" weight="bold" style={styles.centered}>
              {t('booking.sent.status')}
            </Text>
          </Block>
          <Block step={1}>
            <Text tone="muted" style={styles.centered}>
              {t('booking.sent.body', { provider: view.providerName })}
            </Text>
          </Block>
          <Block step={2}>
            <SentCard view={view} locale={locale} zone={zone} />
          </Block>
          <Block step={3}>
            <View style={styles.buttons}>
              <Button label={t('booking.sent.viewBookings')} onPress={() => router.dismissTo('/bookings')} />
              <Pressable accessibilityRole="button" onPress={() => router.dismissTo('/home')} style={styles.home}>
                <Text variant="button" weight="semibold" tone="brand">
                  {t('booking.sent.home')}
                </Text>
              </Pressable>
            </View>
          </Block>
        </ScrollView>
      )}
    </View>
  );
}

function Block({ step, children }: { step: number; children: ReactNode }) {
  return <Animated.View entering={rise(step)}>{children}</Animated.View>;
}

function SentCard({ view, locale, zone }: { view: SentView; locale: Locale; zone: string }) {
  const { t } = useTranslation('customer');
  const range = formatTimeRange(view.startsAt, view.endsAt, locale, zone);
  const hours = Math.round((Date.parse(view.endsAt) - Date.parse(view.startsAt)) / HOUR_MS);

  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <Avatar name={view.providerName} size={36} />
        <View style={styles.headText}>
          <Text variant="button" weight="bold">
            {view.providerName}
          </Text>
          <Text variant="label" tone="muted">
            {t('booking.sent.standard')}
          </Text>
        </View>
        <Text variant="caption" weight="semibold" tone="muted">
          {view.referenceNo}
        </Text>
      </View>
      <View style={styles.rule} />
      <View style={styles.block}>
        <Text variant="button" weight="bold">
          {fullDate(dateOn(view.startsAt, zone), locale)}
        </Text>
        <Text variant="label" tone="muted">
          {view.allDay ? t('booking.summary.fullDay', { range }) : t('booking.summary.time', { range, hours })}
        </Text>
      </View>
      <View style={styles.block}>
        <Text variant="button" weight="bold">
          {view.address.address}
        </Text>
        {view.address.details && (
          <Text variant="label" tone="muted">
            {view.address.details}
          </Text>
        )}
      </View>
      {view.services.map((s, i) => (
        <View key={`${s.id ?? 'service'}-${i}`} style={styles.line}>
          <View style={styles.lineText}>
            <Text variant="button" weight="semibold">
              {s.title}
            </Text>
            <Text variant="caption" tone="muted">
              {s.hours === null ? t('booking.summary.lineFullDay', { quantity: s.quantity }) : t('booking.summary.line', { quantity: s.quantity, hours: s.hours })}
            </Text>
          </View>
          <Text variant="body" weight="semibold">
            {formatRupiah(s.unitPrice * s.quantity)}
          </Text>
        </View>
      ))}
      <View style={styles.rule} />
      <View style={styles.line}>
        <Text variant="body" weight="bold">
          {t('booking.summary.total')}
        </Text>
        <Text variant="title" weight="bold">
          {formatRupiah(view.total)}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.neutral.bg },
  bar: { height: 56, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.neutral.white, borderBottomWidth: 1, borderBottomColor: colors.neutral.line },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  scroll: { padding: spacing[4], gap: spacing[3] },
  icon: { alignItems: 'center', marginTop: spacing[4] },
  lottie: { width: 104, height: 104 },
  centered: { textAlign: 'center' },
  card: { padding: spacing[4], gap: spacing[3], borderRadius: radius.card, backgroundColor: colors.neutral.white, borderWidth: 1, borderColor: colors.neutral.line },
  head: { flexDirection: 'row', alignItems: 'center', gap: spacing[3] },
  headText: { flex: 1 },
  rule: { height: 1, backgroundColor: colors.neutral.line },
  block: { gap: 2 },
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing[3] },
  lineText: { flex: 1, gap: 2 },
  buttons: { gap: spacing[2], marginTop: spacing[2] },
  home: { height: 48, alignItems: 'center', justifyContent: 'center' },
});
