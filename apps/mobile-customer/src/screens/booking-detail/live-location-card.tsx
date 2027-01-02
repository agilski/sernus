import type { BookingAddress, TrackingView } from '@sernus/contracts';
import { formatTime, type Locale } from '@sernus/i18n';
import { Text } from '@sernus/mobile-ui';
import { colors, radius, spacing } from '@sernus/ui-tokens';
import { GoogleMaps } from 'expo-maps';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { LineIcon } from '@/components/line-icon';

import { distanceParts, mapFrame } from '@/utils/tracking';

export interface LiveLocationCardProps {
  trip: TrackingView | undefined;
  address: BookingAddress;
  name: string;
  locale: Locale;
  zone: string;
  /** Opens the live map (C03 Live map): the map and its expand button. */
  onOpen: () => void;
}

/**
 * C03 3 On the way: a small map with the doer and the booking's pin, and one line under it: how far
 * and that it is live, or the last update once points stop (3c Location unavailable). Before the
 * first point the map shows the address alone. Tapping the map or its expand button opens the live map.
 */
export function LiveLocationCard({ trip, address, name, locale, zone, onOpen }: LiveLocationCardProps) {
  const { t } = useTranslation('customer');
  const home = { lat: address.lat, lng: address.lng };
  const point = trip?.lastPoint ?? null;
  const frame = point ? mapFrame(point, home) : mapFrame(home, home);
  const stale = !!trip?.stale && !!point;

  const distance = () => {
    const { unit, value } = distanceParts(trip?.distanceMeters ?? 0);
    return t(`bookingDetail.live.distance.${unit}`, { value });
  };
  const line = !point || trip?.distanceMeters == null ? t('bookingDetail.live.waiting') : stale ? t('bookingDetail.live.stale', { time: formatTime(point.recordedAt, locale, zone), distance: distance() }) : t('bookingDetail.live.live', { distance: distance() });

  const markers = [
    { id: 'home', coordinates: { latitude: home.lat, longitude: home.lng }, title: t('bookingDetail.live.yourAddress') },
    ...(point ? [{ id: 'doer', coordinates: { latitude: point.lat, longitude: point.lng }, title: stale ? t('bookingDetail.live.lastKnown', { time: formatTime(point.recordedAt, locale, zone) }) : name }] : []),
  ];

  return (
    <View testID="live-location" style={styles.card}>
      <Pressable accessibilityRole="button" accessibilityLabel={t('bookingDetail.live.map', { name })} onPress={onOpen} style={styles.map}>
        <GoogleMaps.View
          style={StyleSheet.absoluteFill}
          cameraPosition={frame}
          markers={markers}
          uiSettings={{ zoomControlsEnabled: false, mapToolbarEnabled: false, myLocationButtonEnabled: false, scrollGesturesEnabled: false, zoomGesturesEnabled: false, rotationGesturesEnabled: false, tiltGesturesEnabled: false }}
        />
        {stale && (
          <View style={styles.unavailable}>
            <Text variant="caption" weight="bold" style={styles.unavailableText}>
              {t('bookingDetail.live.unavailable')}
            </Text>
          </View>
        )}
        <Pressable accessibilityRole="button" accessibilityLabel={t('liveMap.open')} onPress={onOpen} hitSlop={6} style={styles.expand}>
          <LineIcon name="expand" size={16} color={colors.neutral.ink} />
        </Pressable>
      </Pressable>
      <Text variant="caption" weight="medium" tone="muted" style={styles.line}>
        {line}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.card, borderWidth: 1, borderColor: colors.neutral.line, backgroundColor: colors.neutral.white, overflow: 'hidden' },
  map: { height: 150, backgroundColor: colors.brand.primaryLight },
  unavailable: { position: 'absolute', top: spacing[3], left: spacing[3], backgroundColor: colors.neutral.white, borderRadius: radius.full, paddingHorizontal: spacing[3], paddingVertical: spacing[1] },
  unavailableText: { color: colors.red.text },
  // 3 On the way: a white 32 px circle at the map's top right.
  expand: { position: 'absolute', top: spacing[3], right: spacing[3], width: 32, height: 32, borderRadius: 16, backgroundColor: colors.neutral.white, alignItems: 'center', justifyContent: 'center' },
  line: { paddingHorizontal: spacing[4], paddingVertical: spacing[3] },
});
