import type { CustomerBookingDetail, DoerTitle, TimelineStep } from '@sernus/contracts';
import type { Locale } from '@sernus/i18n';
import { Text } from '@sernus/mobile-ui';
import { colors, radius, spacing } from '@sernus/ui-tokens';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { stepTime } from '@/utils/booking-dates';
import { stoppedAt } from '@/utils/booking-detail';

const STEPS = 6;

export interface ProgressCardProps {
  booking: CustomerBookingDetail;
  providerName: string;
  /** "AC cleaning" or "AC cleaning + 1 more". */
  serviceLabel: string;
  doer: DoerTitle;
  locale: Locale;
  zone: string;
}

/** C03 Progress card: "Step N of 6", the status, six segments, and the timeline behind View timeline. */
export function ProgressCard({ booking: b, providerName: provider, serviceLabel, doer, locale, zone }: ProgressCardProps) {
  const { t } = useTranslation('customer');
  const { t: tc } = useTranslation('common');
  const [open, setOpen] = useState(false);
  const cancelled = b.status === 'cancelled';
  const stopped = stoppedAt(b.timeline);
  const step = cancelled ? stopped.step : (b.step ?? 1);
  const status = cancelled ? stopped.status : b.status;
  const name = b.operator?.name ?? t(`bookingDetail.yourDoer.${doer}`);

  const lineOf = (s: TimelineStep): string | null => {
    if (s.at === null) {
      if (cancelled || s.status === 'pending' || !isAhead(s.status)) return null;
      return t(`bookingDetail.ahead.${s.status}`, { provider, doer: t(`bookingDetail.doer.${doer}`) });
    }
    const at = stepTime(s.at, locale, zone);
    switch (s.status) {
      case 'pending':
        return t('bookingDetail.timeline.pending', { at, service: serviceLabel });
      case 'booked': {
        const confirmed = t('bookingDetail.timeline.booked', { at, provider });
        return b.operator?.name ? `${confirmed} ${t('bookingDetail.timeline.assigned', { name: b.operator.name })}` : confirmed;
      }
      case 'on_the_way':
      case 'on_progress':
        return t(`bookingDetail.timeline.${s.status}`, { at, name });
      case 'finished':
      case 'completed':
        return t(`bookingDetail.timeline.${s.status}`, { at });
      default:
        return null;
    }
  };

  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <View style={styles.headText}>
          <Text variant="caption" tone="muted">
            {cancelled ? t('bookingDetail.stopped', { step }) : t('bookingDetail.step', { step })}
          </Text>
          <Text variant="button" weight="bold">
            {/* Customers read "Payment due" for Finished. */}
            {status === 'finished' ? t('bookingStatus.finished') : tc(`bookingStatus.${status}`)}
          </Text>
        </View>
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} hitSlop={spacing[2]}>
          <Text variant="label" weight="semibold" tone="brand">
            {open ? t('bookingDetail.hideTimeline') : t('bookingDetail.viewTimeline')}
          </Text>
        </Pressable>
      </View>
      <View style={styles.segments} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {Array.from({ length: STEPS }, (_, i) => (
          <View key={i} style={[styles.segment, { backgroundColor: i < step ? colors.brand.primary : colors.neutral.line }]} />
        ))}
      </View>
      {open && (
        <View style={styles.timeline}>
          {b.timeline.map((s) => {
            const line = lineOf(s);
            if (!line) return null;
            return (
              <View key={s.status} style={styles.row}>
                <View style={[styles.dot, { backgroundColor: s.at ? colors.brand.primary : colors.neutral.line }]} />
                <Text variant="label" tone={s.at ? 'default' : 'muted'} style={styles.rowText}>
                  {line}
                </Text>
              </View>
            );
          })}
        </View>
      )}
    </View>
  );
}

const AHEAD = ['booked', 'on_the_way', 'on_progress', 'finished', 'completed'] as const;
const isAhead = (s: string): s is (typeof AHEAD)[number] => (AHEAD as readonly string[]).includes(s);

const styles = StyleSheet.create({
  card: { padding: spacing[4], gap: spacing[3], borderRadius: radius.card, backgroundColor: colors.neutral.white, borderWidth: 1, borderColor: colors.neutral.line },
  head: { flexDirection: 'row', alignItems: 'center', gap: spacing[3] },
  headText: { flex: 1, gap: 2 },
  segments: { flexDirection: 'row', gap: spacing[1] },
  segment: { flex: 1, height: 4, borderRadius: radius.full },
  timeline: { gap: spacing[3], marginTop: spacing[1] },
  row: { flexDirection: 'row', gap: spacing[3], alignItems: 'flex-start' },
  dot: { width: 8, height: 8, borderRadius: 4, marginTop: 5 },
  rowText: { flex: 1 },
});
