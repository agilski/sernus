import type { BookedService, BookingAddress } from '@sernus/contracts';
import { formatTimeRange, type Locale } from '@sernus/i18n';
import { Text } from '@sernus/mobile-ui';
import { colors, formatRupiah, radius, spacing } from '@sernus/ui-tokens';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { Avatar } from '@/components/avatar';
import { dateOn, fullDate } from '@/utils/booking-dates';

const HOUR_MS = 3_600_000;

export interface BookingSummaryCardProps {
  providerName: string;
  /** "Standard" under the name. */
  typeLabel: string;
  /** Booking sent shows the reference in the corner; the detail has it in its title. */
  reference?: string | null;
  startsAt: string;
  endsAt: string;
  allDay: boolean;
  address: BookingAddress;
  services: BookedService[];
  total: number;
  /** "Total" or "Estimated total". */
  totalLabel: string;
  locale: Locale;
  /** The clock the times are shown on. */
  zone: string;
}

/**
 * Layout A (design.md, 23 Dec 2026): the provider, then the date with time and length, the address
 * with its note, each service ("1 × 1 hour", price), a line and the total. Booking sent and the
 * booking detail.
 */
export function BookingSummaryCard({ providerName, typeLabel, reference, startsAt, endsAt, allDay, address, services, total, totalLabel, locale, zone }: BookingSummaryCardProps) {
  const { t } = useTranslation('customer');
  const range = formatTimeRange(startsAt, endsAt, locale, zone);
  const hours = Math.round((Date.parse(endsAt) - Date.parse(startsAt)) / HOUR_MS);

  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <Avatar name={providerName} size={36} />
        <View style={styles.headText}>
          <Text variant="button" weight="bold">
            {providerName}
          </Text>
          <Text variant="label" tone="muted">
            {typeLabel}
          </Text>
        </View>
        {reference && (
          <Text variant="caption" weight="semibold" tone="muted">
            {reference}
          </Text>
        )}
      </View>
      <View style={styles.rule} />
      <View style={styles.block}>
        <Text variant="button" weight="bold">
          {fullDate(dateOn(startsAt, zone), locale)}
        </Text>
        <Text variant="label" tone="muted">
          {allDay ? t('booking.summary.fullDay', { range }) : t('booking.summary.time', { range, hours })}
        </Text>
      </View>
      <View style={styles.block}>
        <Text variant="button" weight="bold">
          {address.address}
        </Text>
        {address.details && (
          <Text variant="label" tone="muted">
            {address.details}
          </Text>
        )}
      </View>
      {services.map((s, i) => (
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
          {totalLabel}
        </Text>
        <Text variant="title" weight="bold">
          {formatRupiah(total)}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { padding: spacing[4], gap: spacing[3], borderRadius: radius.card, backgroundColor: colors.neutral.white, borderWidth: 1, borderColor: colors.neutral.line },
  head: { flexDirection: 'row', alignItems: 'center', gap: spacing[3] },
  headText: { flex: 1 },
  rule: { height: 1, backgroundColor: colors.neutral.line },
  block: { gap: 2 },
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing[3] },
  lineText: { flex: 1, gap: 2 },
});
