import type { AvailabilityDay } from '@sernus/contracts';
import { formatMonth, type Locale } from '@sernus/i18n';
import { Button, Text } from '@sernus/mobile-ui';
import { colors, spacing } from '@sernus/ui-tokens';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { LineIcon } from '@/components/line-icon';
import { dayOpenFor, monthGrid, monthsOf, startGrid } from '@/utils/booking-form';

import { fullDate } from '@/utils/booking-dates';
import { SectionTitle } from './section-title';

export interface DateTimeSectionProps {
  days: AvailabilityDay[];
  locale: Locale;
  loading: boolean;
  failed: boolean;
  onRetry: () => void;
  /** The visit's hours: 0 with no service yet, null for a full-day visit. */
  hours: number | null;
  date: string | null;
  onDate: (date: string) => void;
  /** The picked start (UTC). */
  start: string | null;
  onStart: (start: string) => void;
  /** Set after Submit found the time taken: the red line replaces the heading. */
  taken: boolean;
  /** A plain title in place of the form's numbered one (the reschedule sheet's "New date and time"). */
  heading?: string;
}

/** 2. Date and time: a month calendar of the next 30 days (free days dark), then the day's start times. */
export function DateTimeSection({ days, locale, loading, failed, onRetry, hours, date, onDate, start, onStart, taken, heading }: DateTimeSectionProps) {
  const { t } = useTranslation('customer');
  const months = monthsOf(days.map((d) => d.date));
  const [shown, setShown] = useState(0);
  const month = months[Math.min(shown, months.length - 1)];
  const byDate = new Map(days.map((d) => [d.date, d]));
  const picked = date ? byDate.get(date) : undefined;
  const weekdays = t('booking.when.weekdays').split(' ');

  return (
    <View style={styles.section}>
      {heading ? (
        <Text variant="title" weight="bold">
          {heading}
        </Text>
      ) : (
        <SectionTitle title={t('booking.when.heading')} required />
      )}
      {loading && <ActivityIndicator color={colors.brand.primary} style={styles.loading} />}
      {failed && (
        <View style={styles.failed}>
          <Text variant="label" tone="muted">
            {t('booking.when.loadFailed')}
          </Text>
          <Button variant="secondary" size="md" label={t('booking.when.tryAgain')} onPress={onRetry} />
        </View>
      )}
      {month && (
        <>
          <View style={styles.monthRow}>
            <Text variant="button" weight="semibold">
              {formatMonth(month, locale)}
            </Text>
            <View style={styles.arrows}>
              <Pressable accessibilityRole="button" accessibilityLabel={t('booking.when.previousMonth')} disabled={shown === 0} onPress={() => setShown(shown - 1)} hitSlop={spacing[2]}>
                <LineIcon name="chevronLeft" size={18} color={shown === 0 ? colors.grey.disabled : colors.neutral.muted} />
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel={t('booking.when.nextMonth')} disabled={shown >= months.length - 1} onPress={() => setShown(shown + 1)} hitSlop={spacing[2]}>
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
                const open = dayOpenFor(byDate.get(d));
                const selected = d === date;
                return (
                  <Pressable
                    key={d}
                    accessibilityRole="button"
                    accessibilityLabel={fullDate(d, locale)}
                    accessibilityState={{ disabled: !open, selected }}
                    disabled={!open}
                    onPress={() => onDate(d)}
                    style={styles.cell}
                  >
                    <View style={[styles.day, selected && styles.daySelected]}>
                      <Text variant="body" weight={selected ? 'bold' : 'medium'} style={{ color: selected ? colors.neutral.white : open ? colors.neutral.ink : colors.grey.border }}>
                        {Number(d.slice(8))}
                      </Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          ))}
        </>
      )}
      {!loading && !failed && days.length > 0 && !days.some(dayOpenFor) && (
        <Text variant="label" tone="muted">
          {t('booking.when.noDays')}
        </Text>
      )}
      {picked && <Times day={picked} locale={locale} hours={hours} start={start} onStart={onStart} taken={taken} />}
    </View>
  );
}

interface TimesProps {
  day: AvailabilityDay;
  locale: Locale;
  hours: number | null;
  start: string | null;
  onStart: (start: string) => void;
  taken: boolean;
}

/** The picked day's heading and start chips, three a row: free ones white, the picked one Very Peri, taken ones grey. */
function Times({ day, locale, hours, start, onStart, taken }: TimesProps) {
  const { t } = useTranslation('customer');
  const date = fullDate(day.date, locale);
  const heading =
    hours === null ? t('booking.when.fullDay', { date, time: day.hours?.opens ?? '' }) : hours === 0 ? t('booking.when.addService', { date }) : t('booking.when.startsFor', { date, hours });
  const free = new Map(day.slots.map((s) => [s.time, s.start]));

  return (
    <View style={styles.times}>
      {taken ? (
        <Text variant="label" weight="semibold" accessibilityLiveRegion="polite" style={styles.taken}>
          {t('booking.when.taken')}
        </Text>
      ) : (
        <Text variant="label" weight="semibold" tone="muted">
          {heading}
        </Text>
      )}
      {hours !== null && hours > 0 && (
        <View style={styles.grid}>
          {startGrid(day.hours).map((time) => {
            const at = free.get(time);
            const selected = at !== undefined && at === start;
            return (
              <Pressable
                key={time}
                accessibilityRole="button"
                accessibilityLabel={at ? time : t('booking.when.takenLabel', { time })}
                accessibilityState={{ disabled: !at, selected }}
                disabled={!at}
                onPress={() => at && onStart(at)}
                style={[styles.chip, selected ? styles.chipSelected : !at && styles.chipTaken]}
              >
                <Text variant="body" weight="semibold" style={{ color: selected ? colors.neutral.white : at ? colors.neutral.ink : colors.grey.placeholder }}>
                  {time}
                </Text>
              </Pressable>
            );
          })}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { padding: spacing[4], gap: spacing[2] },
  loading: { marginVertical: spacing[4] },
  failed: { gap: spacing[2] },
  monthRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: spacing[2] },
  arrows: { flexDirection: 'row', gap: spacing[4] },
  week: { flexDirection: 'row' },
  cell: { flex: 1, height: 36, alignItems: 'center', justifyContent: 'center', textAlign: 'center' },
  day: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  daySelected: { backgroundColor: colors.brand.primary },
  times: { gap: spacing[3], marginTop: spacing[2] },
  taken: { color: colors.tone.problem.text },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing[3] },
  chip: { width: '30%', flexGrow: 1, maxWidth: '32%', height: 40, borderRadius: 10, borderWidth: 1, borderColor: colors.neutral.line, backgroundColor: colors.neutral.white, alignItems: 'center', justifyContent: 'center' },
  chipSelected: { backgroundColor: colors.brand.primary, borderColor: colors.brand.primary },
  chipTaken: { backgroundColor: colors.grey.fill, borderColor: colors.grey.fill },
});
