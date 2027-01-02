import { formatMonth, intlLocale, type Locale } from '@sernus/i18n';
import { Button, Text } from '@sernus/mobile-ui';
import { colors, spacing } from '@sernus/ui-tokens';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { BottomSheet } from '@/components/bottom-sheet';
import { LineIcon } from '@/components/line-icon';
import { fullDate } from '@/utils/booking-dates';
import { monthGrid } from '@/utils/booking-form';
import { addDays } from '@/utils/quote-form';

export interface StartDateSheetProps {
  open: boolean;
  onClose: () => void;
  locale: Locale;
  /** From quoteDateRange: today (ringed), the first date allowed and the last. */
  range: { today: string; earliest: string; latest: string };
  noticeDays: number;
  picked: string | null;
  onPick: (date: string) => void;
}

/** The months from today's to the last allowed date's. */
const monthsBetween = (from: string, to: string): string[] => {
  const months: string[] = [];
  for (let d = `${from.slice(0, 7)}-01`; d.slice(0, 7) <= to.slice(0, 7); d = addDays(d, 32).slice(0, 7) + '-01') months.push(d.slice(0, 7));
  return months;
};

/** C06 Form – Pick start date: a month calendar, dates outside the allowed range grey, and why. */
export function StartDateSheet({ open, onClose, locale, range, noticeDays, picked, onPick }: StartDateSheetProps) {
  const { t } = useTranslation('customer');
  const months = monthsBetween(range.today, range.latest);
  const [shown, setShown] = useState(() => Math.max(0, months.indexOf((picked ?? range.earliest).slice(0, 7))));
  const month = months[Math.min(shown, months.length - 1)]!;
  const weekdays = t('booking.when.weekdays').split(' ');
  const earliest = new Intl.DateTimeFormat(intlLocale(locale), { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${range.earliest}T00:00:00Z`));

  return (
    <BottomSheet isPresented={open} onDismiss={onClose} containerColor={colors.neutral.white}>
      <View style={styles.content}>
        <Text variant="h3" weight="bold" accessibilityRole="header">
          {t('quote.request.dateSheet.title')}
        </Text>
        <View style={styles.monthRow}>
          <Text variant="button" weight="semibold">
            {formatMonth(month, locale)}
          </Text>
          <View style={styles.arrows}>
            <Pressable accessibilityRole="button" accessibilityLabel={t('booking.when.previousMonth')} disabled={shown === 0} onPress={() => setShown(shown - 1)} hitSlop={spacing[2]}>
              <LineIcon name="chevronLeft" size={18} color={shown === 0 ? colors.grey.disabled : colors.neutral.muted} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('booking.when.nextMonth')}
              disabled={shown >= months.length - 1}
              onPress={() => setShown(shown + 1)}
              hitSlop={spacing[2]}
            >
              <LineIcon name="chevronRight" size={18} color={shown >= months.length - 1 ? colors.grey.disabled : colors.neutral.muted} />
            </Pressable>
          </View>
        </View>
        <View style={styles.week}>
          {weekdays.map((w) => (
            <Text key={w} variant="caption" weight="semibold" tone="muted" style={styles.cell}>
              {w}
            </Text>
          ))}
        </View>
        {monthGrid(month).map((week, i) => (
          <View key={i} style={styles.week}>
            {week.map((d, j) => {
              if (!d) return <View key={j} style={styles.cell} />;
              const open = d >= range.earliest && d <= range.latest;
              const selected = d === picked;
              return (
                <Pressable
                  key={d}
                  accessibilityRole="button"
                  accessibilityLabel={fullDate(d, locale)}
                  accessibilityState={{ disabled: !open, selected }}
                  disabled={!open}
                  onPress={() => onPick(d)}
                  style={styles.cell}
                >
                  <View style={[styles.day, d === range.today && styles.today, selected && styles.daySelected]}>
                    <Text variant="body" weight={selected ? 'bold' : 'medium'} style={{ color: selected ? colors.neutral.white : open ? colors.neutral.ink : colors.grey.border }}>
                      {Number(d.slice(8))}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        ))}
        <Text variant="label" tone="muted">
          {noticeDays > 0 ? t('quote.request.dateSheet.hintNotice', { count: noticeDays, date: earliest }) : t('quote.request.dateSheet.hint', { date: earliest })}
        </Text>
        <Button variant="secondary" label={t('quote.request.dateSheet.cancel')} onPress={onClose} />
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing[5], gap: spacing[3] },
  monthRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  arrows: { flexDirection: 'row', gap: spacing[4] },
  week: { flexDirection: 'row' },
  cell: { flex: 1, height: 40, alignItems: 'center', justifyContent: 'center', textAlign: 'center' },
  day: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  today: { borderWidth: 1, borderColor: colors.grey.disabled },
  daySelected: { backgroundColor: colors.brand.primary, borderWidth: 0 },
});
