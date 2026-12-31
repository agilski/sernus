import type { ChatBookingCard, ChatThread } from '@sernus/contracts';
import { formatDate, formatDateTime, type Locale } from '@sernus/i18n';
import { StatusBadge, Text } from '@sernus/mobile-ui';
import { colors, spacing } from '@sernus/ui-tokens';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { Avatar } from '@/components/avatar';
import { LineIcon } from '@/components/line-icon';
import { dateOn } from '@/utils/booking-dates';
import { chatSubtitle } from '@/utils/chat';

export interface ThreadHeaderProps {
  name: string;
  operators: ChatThread['operators'];
  /** The doer in lower case, as the header writes it ("technician"). */
  doer: string;
  categoryName: string | null;
  onBack: () => void;
}

/** C07 thread header: back, initials, the provider, and who is in the chat now (else the category). */
export function ThreadHeader({ name, operators, doer, categoryName, onBack }: ThreadHeaderProps) {
  const { t } = useTranslation('customer');
  const subtitle = chatSubtitle(operators);
  return (
    <View style={styles.bar}>
      <Pressable accessibilityRole="button" accessibilityLabel={t('chat.thread.back')} onPress={onBack} hitSlop={spacing[2]} style={styles.back}>
        <LineIcon name="back" size={24} strokeWidth={2.4} />
      </Pressable>
      <Avatar name={name} size={34} />
      <View style={styles.text}>
        <Text variant="button" weight="bold" numberOfLines={1} accessibilityRole="header">
          {name}
        </Text>
        {subtitle.kind === 'operator' ? (
          <Text variant="caption" tone="brand" numberOfLines={1}>
            {t('chat.thread.inChat', { name: subtitle.name, doer })}
          </Text>
        ) : categoryName ? (
          <Text variant="caption" tone="muted" numberOfLines={1}>
            {categoryName}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

/** "AC service · Fri 14 Nov, 10:30" (a full-day visit has no time). */
export function bookingLine(booking: ChatBookingCard, locale: Locale, zone: string, t: (key: 'chat.thread.bookingLine', values: { service: string; when: string }) => string) {
  const when = booking.allDay ? formatDate(dateOn(booking.startsAt, zone), locale) : formatDateTime(booking.startsAt, locale, zone);
  return t('chat.thread.bookingLine', { service: booking.serviceTitle, when });
}

export interface BookingStripProps {
  booking: ChatBookingCard | null;
  locale: Locale;
  zone: string;
  onView: (bookingId: string) => void;
  onBook: () => void;
}

/** Under the header: the open booking with View booking, or No booking yet with Book now. */
export function BookingStrip({ booking, locale, zone, onView, onBook }: BookingStripProps) {
  const { t } = useTranslation('customer');
  return (
    <View style={styles.strip}>
      {booking ? (
        <>
          <StatusBadge status={booking.status} />
          <Text variant="label" weight="medium" numberOfLines={1} style={styles.flex}>
            {bookingLine(booking, locale, zone, t)}
          </Text>
          <Pressable accessibilityRole="button" onPress={() => onView(booking.id)} hitSlop={spacing[2]}>
            <Text variant="label" weight="bold" tone="brand">
              {t('chat.thread.viewBooking')}
            </Text>
          </Pressable>
        </>
      ) : (
        <>
          <Text variant="label" weight="medium" style={styles.flex}>
            {t('chat.thread.noBooking')}
          </Text>
          <Pressable accessibilityRole="button" onPress={onBook} hitSlop={spacing[2]}>
            <Text variant="label" weight="bold" tone="brand">
              {t('chat.thread.bookNow')}
            </Text>
          </Pressable>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { height: 60, flexDirection: 'row', alignItems: 'center', gap: spacing[2], paddingHorizontal: spacing[3], backgroundColor: colors.neutral.white, borderBottomWidth: 1, borderBottomColor: colors.neutral.line },
  back: { width: 32, alignItems: 'center' },
  text: { flex: 1, marginLeft: spacing[1] },
  strip: { height: 48, flexDirection: 'row', alignItems: 'center', gap: spacing[2], paddingHorizontal: spacing[4], backgroundColor: colors.neutral.white, borderBottomWidth: 1, borderBottomColor: colors.neutral.line },
  flex: { flex: 1 },
});
