import type { CustomerBookingCard } from '@sernus/contracts';
import { formatDate, formatTime, isLocale } from '@sernus/i18n';
import { StatusBadge, Text } from '@sernus/mobile-ui';
import { colors, radius, spacing } from '@sernus/ui-tokens';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { Avatar } from '@/components/avatar';
import { deviceTimeZone } from '@/utils/clock';
import { localDay } from '@/utils/home-rules';

/**
 * C01 "Your active booking": the provider's initials, the service, provider · day · time on the
 * phone's clock, and the status. The ETA line and Track wait for tracking (owner decided 2026-12-26).
 */
export function ActiveBookingCard({ booking, onPress }: { booking: CustomerBookingCard; onPress: () => void }) {
  const { t, i18n } = useTranslation('customer');
  const locale = isLocale(i18n.language) ? i18n.language : 'en';
  const tz = deviceTimeZone();
  const date = formatDate(localDay(booking.startsAt, tz), locale);
  const provider = booking.provider.name ?? '';
  const line = booking.allDay ? t('home.active.lineAllDay', { provider, date }) : t('home.active.line', { provider, date, time: formatTime(booking.startsAt, locale, tz) });

  return (
    <Pressable accessibilityRole="button" accessibilityLabel={t('home.active.open', { service: booking.service.title })} onPress={onPress} style={styles.card}>
      <View style={styles.top}>
        <Avatar name={provider} size={40} />
        <View style={styles.text}>
          <Text variant="button" weight="bold" numberOfLines={1}>
            {booking.service.title}
          </Text>
          <Text variant="caption" tone="muted" numberOfLines={1}>
            {provider ? line : line.replace(/^ · /, '')}
          </Text>
        </View>
      </View>
      <View style={styles.bottom}>
        <StatusBadge status={booking.status} />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.card, borderWidth: 1, borderColor: colors.neutral.line, backgroundColor: colors.neutral.white, paddingHorizontal: spacing[4] },
  top: { flexDirection: 'row', alignItems: 'center', gap: spacing[3], paddingVertical: spacing[4] },
  text: { flex: 1, gap: 2 },
  bottom: { borderTopWidth: 1, borderTopColor: colors.neutral.line, paddingVertical: spacing[3], flexDirection: 'row', alignItems: 'center' },
});
