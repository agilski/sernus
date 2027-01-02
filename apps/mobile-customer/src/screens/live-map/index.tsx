import { RUNNING_LATE_AFTER_MINUTES, type CustomerBookingDetail, type TrackingView } from '@sernus/contracts';
import { formatTime, isLocale, type Locale } from '@sernus/i18n';
import { Button, FormBanner, Text } from '@sernus/mobile-ui';
import { colors, radius, spacing } from '@sernus/ui-tokens';
import { GoogleMaps } from 'expo-maps';
import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Avatar } from '@/components/avatar';
import { LineIcon } from '@/components/line-icon';
import { useBooking } from '@/hooks/use-booking';
import { useCategories, useProviderProfile } from '@/hooks/use-providers';
import { useStartChat } from '@/hooks/use-start-chat';
import { useTracking } from '@/hooks/use-tracking';
import { deviceTimeZone } from '@/utils/clock';
import { distanceParts, mapFrame } from '@/utils/tracking';

type Ended = 'arrived' | 'cancelled' | null;

const endedOf = (b: CustomerBookingDetail | undefined): Ended =>
  b?.status === 'cancelled' ? 'cancelled' : b?.status === 'on_progress' || b?.status === 'finished' || b?.status === 'completed' ? 'arrived' : null;

/**
 * C03 Live map: the On the way card's map, full screen. The doer and the booking's pin with the map
 * free to move, re-centre to see both again, and a sheet with who is coming, how far, when, and
 * Message. Running late, location unavailable and waiting for the first point change the sheet's
 * words; once the job starts or the booking is cancelled the map fades and the sheet says so.
 */
export function LiveMapScreen({ id }: { id: string }) {
  const { t, i18n } = useTranslation('customer');
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const locale: Locale = isLocale(i18n.language) ? i18n.language : 'en';
  const zone = deviceTimeZone();
  const booking = useBooking(id);
  const b = booking.data;
  const trip = useTracking(id, { enabled: b?.status === 'on_the_way' });
  const profile = useProviderProfile(b?.provider.orgId ?? '', null, { enabled: !!b });
  const categories = useCategories().data ?? [];
  const chat = useStartChat();
  const map = useRef<GoogleMaps.MapView>(null);

  const back = () => (router.canGoBack() ? router.back() : router.replace({ pathname: '/booking/[id]', params: { id } }));
  const category = categories.find((c) => c.id === profile.data?.categoryId);
  const doer = category?.doerTitle ?? 'technician';
  const name = b?.operator?.name ?? t(`bookingDetail.yourDoer.${doer}`);
  const ended = endedOf(b);

  const home = b ? { lat: b.address.lat, lng: b.address.lng } : null;
  const point = ended ? null : (trip.data?.lastPoint ?? null);
  const frame = home ? (point ? mapFrame(point, home) : mapFrame(home, home)) : null;
  // The camera starts on both pins once they are known, then stays where the customer moves it.
  const [start, setStart] = useState<typeof frame>(null);
  if (!start && frame && (point || trip.isFetched || ended)) setStart(frame);
  const stale = !!trip.data?.stale && !!point;
  const time = (iso: string) => formatTime(iso, locale, zone);

  const markers = [
    ...(home ? [{ id: 'home', coordinates: { latitude: home.lat, longitude: home.lng }, title: t('bookingDetail.live.yourAddress') }] : []),
    ...(point ? [{ id: 'doer', coordinates: { latitude: point.lat, longitude: point.lng }, title: stale ? t('bookingDetail.live.lastKnown', { time: time(point.recordedAt) }) : name }] : []),
  ];

  return (
    <View style={styles.screen}>
      <View accessible accessibilityLabel={t('liveMap.map', { name })} style={StyleSheet.absoluteFill}>
        {start && (
          <GoogleMaps.View
            ref={map}
            style={StyleSheet.absoluteFill}
            cameraPosition={start}
            markers={markers}
            uiSettings={{ zoomControlsEnabled: false, mapToolbarEnabled: false, myLocationButtonEnabled: false, compassEnabled: false }}
          />
        )}
      </View>
      {ended && <View style={styles.fade} />}

      <Pressable accessibilityRole="button" accessibilityLabel={t('liveMap.back')} onPress={back} hitSlop={4} style={[styles.round, styles.back, { top: insets.top + spacing[4] }]}>
        <LineIcon name="back" size={20} />
      </Pressable>
      {stale && point && (
        <View style={[styles.pill, { top: insets.top + spacing[4] }]}>
          <Text variant="caption" weight="bold" style={styles.pillText}>
            {t('bookingDetail.live.lastKnown', { time: time(point.recordedAt) })}
          </Text>
        </View>
      )}

      <View style={[styles.sheet, { paddingBottom: insets.bottom + spacing[4] }]}>
        {!ended && frame && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('liveMap.recenter')}
            onPress={() => void map.current?.setCameraPosition({ ...frame, duration: 300 })}
            style={[styles.round, styles.recenter]}
          >
            <LineIcon name="locate" size={20} color={colors.brand.primary} />
          </Pressable>
        )}
        <View style={styles.handle} />
        {!b ? (
          booking.isError && !booking.isFetching ? (
            <View style={styles.body}>
              <FormBanner tone="problem" message={t('liveMap.loadFailed')} />
              <Button variant="secondary" label={t('liveMap.tryAgain')} onPress={() => void booking.refetch()} />
            </View>
          ) : null
        ) : ended ? (
          <EndedSheet ended={ended} name={name} work={category?.workWord ?? 'job'} onBack={back} />
        ) : (
          <TripSheet trip={trip.data} name={name} stale={stale} time={time} onMessage={() => chat.start(b.provider.orgId)} />
        )}
      </View>
    </View>
  );
}

function TripSheet({ trip, name, stale, time, onMessage }: { trip: TrackingView | undefined; name: string; stale: boolean; time: (iso: string) => string; onMessage: () => void }) {
  const { t } = useTranslation('customer');
  const point = trip?.lastPoint ?? null;
  const late = !!trip?.runningLate;
  const away = point && trip?.distanceMeters != null ? t('liveMap.away', { distance: distance(t, trip.distanceMeters) }) : null;
  const arriving = trip?.etaAt ? t('liveMap.arriving', { time: time(trip.etaAt) }) : null;
  // Due at the later of the first arrival time and the start: running late is 30 minutes past that.
  const due = late && trip ? t('liveMap.due', { time: time(new Date(Date.parse(trip.lateAt) - RUNNING_LATE_AFTER_MINUTES * 60_000).toISOString()) }) : null;

  const title = late ? t('liveMap.runningLate', { name }) : stale ? t('liveMap.unavailable') : t('liveMap.onTheWay', { name });
  const parts = !away ? [t('liveMap.waiting'), arriving] : late ? [due, away] : stale && point ? [t('liveMap.lastUpdate', { time: time(point.recordedAt) }), away, arriving] : [away, arriving];

  return (
    <View style={styles.body}>
      <View style={styles.row}>
        <Avatar name={name} size={40} />
        <View style={styles.text}>
          {late && (
            <View style={styles.tag}>
              <Text variant="micro" weight="bold" style={styles.tagText}>
                {t('liveMap.lateTag')}
              </Text>
            </View>
          )}
          <Text variant="button" weight="bold">
            {title}
          </Text>
          <Text variant="label" tone="muted">
            {parts.filter((p): p is string => !!p).join(t('liveMap.join'))}
          </Text>
        </View>
      </View>
      <Button label={t('liveMap.message')} onPress={onMessage} />
    </View>
  );
}

function EndedSheet({ ended, name, work, onBack }: { ended: Exclude<Ended, null>; name: string; work: string; onBack: () => void }) {
  const { t } = useTranslation('customer');
  const arrived = ended === 'arrived';
  return (
    <View style={styles.body}>
      <View style={styles.row}>
        <View style={[styles.mark, arrived ? styles.markDone : styles.markProblem]}>
          <LineIcon name={arrived ? 'check' : 'close'} size={20} color={arrived ? colors.tone.done.text : colors.tone.problem.text} />
        </View>
        <View style={styles.text}>
          <Text variant="button" weight="bold">
            {arrived ? t('liveMap.arrivedTitle', { name }) : t('liveMap.cancelledTitle')}
          </Text>
          <Text variant="label" tone="muted">
            {arrived ? t('liveMap.arrivedBody', { work }) : t('liveMap.cancelledBody')}
          </Text>
        </View>
      </View>
      <Button variant="secondary" label={t('liveMap.backToBooking')} onPress={onBack} />
    </View>
  );
}

const distance = (t: (key: 'bookingDetail.live.distance.m' | 'bookingDetail.live.distance.km', o: { value: number }) => string, meters: number) => {
  const { unit, value } = distanceParts(meters);
  return t(`bookingDetail.live.distance.${unit}`, { value });
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.brand.primaryLight },
  // Job started / Booking cancelled: white over the map, so the sheet reads as the end.
  fade: { ...StyleSheet.absoluteFill, backgroundColor: colors.neutral.white, opacity: 0.6 },
  round: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.neutral.white, alignItems: 'center', justifyContent: 'center', elevation: 2 },
  back: { position: 'absolute', left: spacing[4] },
  recenter: { position: 'absolute', right: spacing[4], top: -(44 + spacing[4]) },
  pill: { position: 'absolute', alignSelf: 'center', backgroundColor: colors.neutral.ink, borderRadius: radius.full, paddingHorizontal: spacing[3], paddingVertical: spacing[2] },
  pillText: { color: colors.neutral.white },
  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: colors.neutral.white, borderTopLeftRadius: radius.sheet, borderTopRightRadius: radius.sheet, paddingTop: spacing[2], paddingHorizontal: spacing[4], elevation: 8 },
  handle: { alignSelf: 'center', width: 36, height: 4, borderRadius: 2, backgroundColor: colors.neutral.line, marginBottom: spacing[4] },
  body: { gap: spacing[4] },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing[3] },
  text: { flex: 1, gap: 2, alignItems: 'flex-start' },
  tag: { backgroundColor: colors.countdown.bg, borderRadius: radius.full, paddingHorizontal: spacing[2], paddingVertical: 2, marginBottom: spacing[1] },
  tagText: { color: colors.countdown.fg },
  mark: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  markDone: { backgroundColor: colors.tone.done.bg },
  markProblem: { backgroundColor: colors.tone.problem.bg },
});
