import { intlLocale, type Locale } from '@sernus/i18n';
import { Text } from '@sernus/mobile-ui';
import { colors, radius, spacing } from '@sernus/ui-tokens';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { BottomSheet } from '@/components/bottom-sheet';
import { useProviderWeek } from '@/hooks/use-providers';
import { addDays, scheduleRows, weekStart } from '@/utils/profile-rules';

/** A calendar date as "Mon 16". */
const dayLabel = (date: string, locale: Locale) =>
  new Intl.DateTimeFormat(intlLocale(locale), { weekday: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`));

/** The week as "16 - 22 Nov". */
const weekLabel = (from: string, locale: Locale) => {
  const day = (date: string, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(intlLocale(locale), { ...options, timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`));
  return `${day(from, { day: 'numeric' })} - ${day(addDays(from, 6), { day: 'numeric', month: 'short' })}`;
};

export interface ScheduleSheetProps {
  open: boolean;
  onClose: () => void;
  providerId: string;
  /** Today on the provider's clock (YYYY-MM-DD). */
  today: string;
  locale: Locale;
  /** Book now at the bottom; left out when the provider can't be booked now. */
  onBook: (() => void) | null;
}

/** C02 Provider Profile / Weekly schedule: Monday to Sunday with hours, closed dates and days off, and this week's free slots. */
export function ScheduleSheet({ open, onClose, providerId, today, locale, onBook }: ScheduleSheetProps) {
  const { t } = useTranslation('customer');
  const copy = 'providerProfile.schedule';
  const from = weekStart(today);
  const week = useProviderWeek(providerId, from, { enabled: open });
  const days = week.data?.days ?? [];
  const rows = scheduleRows(days, today);
  // The API gives no slots in the past (lead time), so the week's sum is what's still free.
  const free = days.reduce((n, d) => n + d.slots.length, 0);

  return (
    <BottomSheet isPresented={open} onDismiss={onClose} containerColor={colors.neutral.white}>
      <View style={styles.content}>
        <View style={styles.head}>
          <Text variant="title" weight="bold" accessibilityRole="header">
            {t(`${copy}.title`)}
          </Text>
          <Text variant="caption" tone="muted">
            {weekLabel(from, locale)}
          </Text>
        </View>
        {week.isPending ? <ActivityIndicator color={colors.brand.primary} style={styles.loading} /> : null}
        {rows.map((row) => (
          <View key={row.date} style={[styles.row, row.today && styles.today]}>
            <Text variant="label" weight={row.today ? 'bold' : 'medium'} style={styles.day}>
              {dayLabel(row.date, locale)}
            </Text>
            <View style={styles.tag}>
              {row.today ? (
                <Text variant="micro" weight="semibold" tone="brand">
                  {t(`${copy}.today`)}
                </Text>
              ) : row.kind === 'closed' && row.reason ? (
                <Text variant="micro" weight="semibold" style={styles.reason}>
                  {row.reason}
                </Text>
              ) : null}
            </View>
            {row.kind === 'open' ? (
              <Text variant="label" weight={row.today ? 'bold' : 'regular'}>
                {`${row.opens} - ${row.closes}`}
              </Text>
            ) : (
              <Text variant="label" style={styles.off}>
                {row.kind === 'closed' ? t(`${copy}.closed`) : t(`${copy}.dayOff`)}
              </Text>
            )}
          </View>
        ))}
        {week.isSuccess ? (
          <View style={styles.foot}>
            <Text variant="caption" tone="muted">
              {t(`${copy}.freeThisWeek`, { count: free })}
            </Text>
            {onBook ? (
              <Pressable accessibilityRole="button" onPress={onBook} hitSlop={8}>
                <Text variant="label" weight="bold" tone="brand">
                  {t('providerProfile.bookNow')}
                </Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing[5], gap: spacing[1] },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing[3] },
  loading: { marginVertical: spacing[6] },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 34, paddingHorizontal: spacing[2], borderRadius: radius.sm },
  today: { backgroundColor: colors.brand.primaryLight },
  day: { width: 64 },
  tag: { flex: 1 },
  reason: { color: colors.amber.text },
  off: { color: colors.grey.icon },
  foot: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderTopWidth: 1, borderColor: colors.neutral.line, paddingTop: spacing[3], marginTop: spacing[3] },
});
