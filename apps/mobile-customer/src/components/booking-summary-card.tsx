import type { BookedService, BookingAddress } from '@sernus/contracts';
import { formatTimeRange, type Locale } from '@sernus/i18n';
import { Text } from '@sernus/mobile-ui';
import { colors, formatRupiah, radius, spacing } from '@sernus/ui-tokens';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { Avatar } from '@/components/avatar';
import { DuoIcon } from '@/components/duo-icon';
import { LineIcon } from '@/components/line-icon';
import { dateOn, fullDate } from '@/utils/booking-dates';

const HOUR_MS = 3_600_000;
/** The icon column: the blocks' icons sit centred under the provider's avatar. */
const ICON = 36;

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
  /** The booking detail's card: a chevron shows or hides everything under the provider. */
  closable?: { startOpen: boolean };
  /** 40 on the booking detail, 36 on Booking sent (Figma). */
  avatarSize?: number;
}

/**
 * Layout A (design.md, 23 Dec 2026): the provider, then blob icon blocks: calendar (date bold; time and
 * length), pin (address bold; its note), toolbox (each service: name, "1 × 1 hour", price), a line and
 * the total. Booking sent and the booking detail; on the detail a closed card shows only the provider.
 */
export function BookingSummaryCard({
  providerName,
  typeLabel,
  reference,
  startsAt,
  endsAt,
  allDay,
  address,
  services,
  total,
  totalLabel,
  locale,
  zone,
  closable,
  avatarSize = 40,
}: BookingSummaryCardProps) {
  const { t } = useTranslation('customer');
  const [open, setOpen] = useState(closable?.startOpen ?? true);
  const range = formatTimeRange(startsAt, endsAt, locale, zone);
  const hours = Math.round((Date.parse(endsAt) - Date.parse(startsAt)) / HOUR_MS);
  const column = { width: Math.max(avatarSize, ICON) };

  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <View style={[styles.column, column]}>
          <Avatar name={providerName} size={avatarSize} />
        </View>
        <View style={styles.text}>
          <Text variant="button" weight="bold">
            {providerName}
          </Text>
          <Text variant="caption" tone="muted">
            {typeLabel}
          </Text>
        </View>
        {reference && (
          <Text variant="caption" weight="semibold" tone="muted">
            {reference}
          </Text>
        )}
        {closable && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              open ? t('bookingDetail.hideDetails') : t('bookingDetail.showDetails')
            }
            accessibilityState={{ expanded: open }}
            onPress={() => setOpen(!open)}
            hitSlop={spacing[3]}
          >
            <View style={open && styles.flip}>
              <LineIcon name="chevronDown" size={20} color={colors.neutral.muted} strokeWidth={2} />
            </View>
          </Pressable>
        )}
      </View>
      {open && (
        <>
          <View style={styles.rule} />
          <Block icon="calendar" column={column}>
            <Text variant="button" weight="bold">
              {fullDate(dateOn(startsAt, zone), locale)}
            </Text>
            <Text variant="label" tone="muted">
              {allDay
                ? t('booking.summary.fullDay', { range })
                : t('booking.summary.time', { range, hours })}
            </Text>
          </Block>
          <Block icon="pin" column={column}>
            <Text variant="button" weight="bold">
              {address.address}
            </Text>
            {address.details && (
              <Text variant="label" tone="muted">
                {address.details}
              </Text>
            )}
          </Block>
          <Block icon="toolbox" column={column} gap={spacing[3]}>
            {services.map((s, i) => (
              <View key={`${s.id ?? 'service'}-${i}`} style={styles.line}>
                <View style={styles.text}>
                  <Text variant="button" weight="semibold">
                    {s.title}
                  </Text>
                  <Text variant="caption" tone="muted">
                    {s.hours === null
                      ? t('booking.summary.lineFullDay', { quantity: s.quantity })
                      : t('booking.summary.line', { quantity: s.quantity, hours: s.hours })}
                  </Text>
                </View>
                <Text variant="body" weight="semibold">
                  {formatRupiah(s.unitPrice * s.quantity)}
                </Text>
              </View>
            ))}
          </Block>
          {/* The line and the total start at the text, not under the icons (Figma). */}
          <View style={[styles.indent, { marginLeft: column.width + spacing[3] }]}>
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
        </>
      )}
    </View>
  );
}

function Block({
  icon,
  column,
  gap = 2,
  children,
}: {
  icon: 'calendar' | 'pin' | 'toolbox';
  column: { width: number };
  gap?: number;
  children: ReactNode;
}) {
  return (
    <View testID={`block-${icon}`} style={styles.block}>
      <View style={[styles.column, column]}>
        <DuoIcon name={icon} size={ICON} />
      </View>
      <View style={[styles.blockText, { gap }]}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: spacing[4],
    gap: spacing[4],
    borderRadius: radius.card,
    backgroundColor: colors.neutral.white,
    borderWidth: 1,
    borderColor: colors.neutral.line,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: spacing[3] },
  column: { alignItems: 'center' },
  text: { flex: 1, gap: 2 },
  flip: { transform: [{ rotate: '180deg' }] },
  rule: { height: 1, backgroundColor: colors.neutral.line },
  block: { flexDirection: 'row', alignItems: 'center', gap: spacing[3] },
  blockText: { flex: 1 },
  line: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing[3],
  },
  indent: { gap: spacing[4] },
});
