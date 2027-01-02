import type { CustomerBookingCard } from '@sernus/contracts';
import { formatDate, formatTime, isLocale } from '@sernus/i18n';
import { Button, SkeletonBlock, SkeletonText, StatusBadge, Text } from '@sernus/mobile-ui';
import { colors, formatRupiah, radius, spacing } from '@sernus/ui-tokens';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { Avatar } from '@/components/avatar';
import { deviceTimeZone } from '@/utils/clock';
import { localDay } from '@/utils/home-rules';

/** What the card's booking has to pay now: the final invoice's balance, or a quote's deposit. */
export interface ActiveDue {
  amount: number;
  deposit: boolean;
}

/**
 * C01 "Your active booking": the provider's initials, the service, provider · day · time on the
 * phone's clock, and the status. The ETA line and Track wait for tracking (owner decided 2026-12-26).
 * A booking to pay (1 Jan 2027) adds the amount beside the status and a full-width Pay button under
 * it, which opens Payment; the rest of the card still opens the booking.
 */
export function ActiveBookingCard({ booking, due = null, onPress, onPay }: { booking: CustomerBookingCard; due?: ActiveDue | null; onPress: () => void; onPay?: () => void }) {
  const { t, i18n } = useTranslation('customer');
  const locale = isLocale(i18n.language) ? i18n.language : 'en';
  const tz = deviceTimeZone();
  const date = formatDate(localDay(booking.startsAt, tz), locale);
  const provider = booking.provider.name ?? '';
  const line = booking.allDay ? t('home.active.lineAllDay', { provider, date }) : t('home.active.line', { provider, date, time: formatTime(booking.startsAt, locale, tz) });
  const amount = due ? formatRupiah(due.amount) : '';

  return (
    <View style={styles.card}>
      {/* The Pay button sits outside this pressable, so screen readers reach both. */}
      <Pressable accessibilityRole="button" accessibilityLabel={t('home.active.open', { service: booking.service.title })} onPress={onPress}>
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
          {due && (
            <Text variant="label" weight="bold" style={styles.amount}>
              {due.deposit ? t('home.active.deposit', { amount }) : t('home.active.toPay', { amount })}
            </Text>
          )}
        </View>
      </Pressable>
      {due && onPay && (
        <View style={styles.pay}>
          <Button label={due.deposit ? t('home.active.payDeposit') : t('home.active.pay', { amount })} onPress={onPay} size="md" />
        </View>
      )}
    </View>
  );
}

/** The same card while it loads (put it inside a `Skeleton`): avatar, service, line and status as grey blocks. */
export function ActiveBookingCardSkeleton() {
  return (
    <View style={styles.card}>
      <View style={styles.top}>
        <SkeletonBlock width={40} height={40} radius={20} />
        <View style={styles.text}>
          <SkeletonText variant="button" width={82} />
          <SkeletonText variant="caption" width={189} />
        </View>
      </View>
      <View style={styles.bottom}>
        <SkeletonBlock width={86} height={22} radius={11} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.card, borderWidth: 1, borderColor: colors.neutral.line, backgroundColor: colors.neutral.white, paddingHorizontal: spacing[4] },
  top: { flexDirection: 'row', alignItems: 'center', gap: spacing[3], paddingVertical: spacing[4] },
  text: { flex: 1, gap: 2 },
  bottom: { borderTopWidth: 1, borderTopColor: colors.neutral.line, paddingVertical: spacing[3], flexDirection: 'row', alignItems: 'center' },
  amount: { flex: 1, textAlign: 'right' },
  pay: { paddingBottom: spacing[4] },
});
