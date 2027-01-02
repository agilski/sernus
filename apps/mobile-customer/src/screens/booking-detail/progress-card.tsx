import type { CustomerBookingDetail, DoerTitle, TimelineStep } from '@sernus/contracts';
import type { Locale } from '@sernus/i18n';
import { Text } from '@sernus/mobile-ui';
import { colors, radius, spacing } from '@sernus/ui-tokens';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import { Circle, Path, Svg } from 'react-native-svg';

import { LineIcon } from '@/components/line-icon';
import { stepTime } from '@/utils/booking-dates';
import { stoppedAt } from '@/utils/booking-detail';

export interface ProgressCardProps {
  booking: CustomerBookingDetail;
  providerName: string;
  /** "AC cleaning" or "AC cleaning + 1 more". */
  serviceLabel: string;
  doer: DoerTitle;
  locale: Locale;
  zone: string;
}

/** C03 Progress card: "Step N of 6", the status, six segments, and the timeline behind View timeline; a quote's seven (C06). */
export function ProgressCard({
  booking: b,
  providerName: provider,
  serviceLabel,
  doer,
  locale,
  zone,
}: ProgressCardProps) {
  const { t } = useTranslation('customer');
  const { t: tc } = useTranslation('common');
  const [open, setOpen] = useState(false);
  // A cancelled booking, or an expired quote, stopped at the last step it reached.
  const cancelled = b.status === 'cancelled' || b.status === 'expired';
  const stopped = stoppedAt(b.timeline);
  const step = cancelled ? stopped.step : (b.step ?? 1);
  const status = cancelled ? stopped.status : b.status;
  const name = b.operator?.name ?? t(`bookingDetail.yourDoer.${doer}`);
  const quote = b.type === 'quote';
  const labelOf = (s: string): string => (quote && isQuoteStep(s) ? t(`quote.steps.${s}`) : s === 'finished' && s === status ? t('bookingStatus.finished') : tc(`bookingStatus.${s as TimelineStep['status']}`));

  const quoteLineOf = (s: TimelineStep): string | null => {
    if (s.at === null) return cancelled || (s.status !== 'finished' && s.status !== 'completed') ? null : t(`quote.ahead.${s.status}`);
    const at = stepTime(s.at, locale, zone);
    if (s.status === 'on_progress' && s.by?.name) return t('quote.timeline.onProgressBy', { at, name: s.by.name });
    return isQuoteStep(s.status) ? t(`quote.timeline.${s.status}`, { at }) : null;
  };

  const lineOf = (s: TimelineStep): string | null => {
    if (s.at === null) {
      if (cancelled || s.status === 'pending' || !isAhead(s.status)) return null;
      return t(`bookingDetail.ahead.${s.status}`, {
        provider,
        doer: t(`bookingDetail.doer.${doer}`),
      });
    }
    const at = stepTime(s.at, locale, zone);
    switch (s.status) {
      case 'pending':
        return t('bookingDetail.timeline.pending', { at, service: serviceLabel });
      case 'booked': {
        const confirmed = t('bookingDetail.timeline.booked', { at, provider });
        return b.operator?.name
          ? `${confirmed} ${t('bookingDetail.timeline.assigned', { name: b.operator.name })}`
          : confirmed;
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

  // Done steps are ticked; the booking's own step is current; a Completed booking has every step done.
  const markerOf = (s: TimelineStep, i: number): Marker =>
    cancelled || b.status === 'completed' || i + 1 < step
      ? 'done'
      : i + 1 === step
        ? 'current'
        : 'upcoming';
  const shown = b.timeline.flatMap((s, i) => {
    const line = quote ? quoteLineOf(s) : lineOf(s);
    // A cancelled booking shows only the steps it reached.
    if (cancelled && s.at === null) return [];
    return [{ s, line, marker: markerOf(s, i) }];
  });

  return (
    <View style={styles.card}>
      <View style={styles.headText}>
        <Text variant="caption" tone="muted">
          {cancelled ? t('bookingDetail.stopped', { step }) : t('bookingDetail.step', { step, total: b.timeline.length })}
        </Text>
        <Text variant="button" weight="bold">
          {/* Customers read "Payment due" for Finished; a quote names its steps ("Requested", "Quote"). */}
          {labelOf(status)}
        </Text>
      </View>
      <View
        style={styles.segments}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        {Array.from({ length: b.timeline.length }, (_, i) => (
          <View
            key={i}
            style={[
              styles.segment,
              { backgroundColor: i < step ? colors.brand.primary : colors.neutral.line },
            ]}
          />
        ))}
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(!open)}
        hitSlop={spacing[2]}
        style={styles.toggle}
      >
        <Text variant="caption" weight="semibold" tone="brand">
          {open ? t('bookingDetail.hideTimeline') : t('bookingDetail.viewTimeline')}
        </Text>
        <View style={open && styles.flip}>
          <LineIcon name="chevronDown" size={14} color={colors.brand.primary} strokeWidth={2.7} />
        </View>
      </Pressable>
      {open && (
        <View style={styles.timeline}>
          {shown.map(({ s, line, marker }, i) => {
            const last = i === shown.length - 1;
            const upcoming = marker === 'upcoming';
            return (
              <View key={s.status} testID={`timeline-${s.status}`} style={styles.row}>
                <View style={styles.rail}>
                  <StepMarker marker={marker} />
                  {!last && (
                    <View
                      style={[
                        styles.connector,
                        {
                          backgroundColor:
                            marker === 'done' ? colors.brand.primary : colors.neutral.line,
                        },
                      ]}
                    />
                  )}
                </View>
                <View style={[styles.rowText, !last && styles.rowGap]}>
                  <Text
                    variant="body"
                    weight={marker === 'current' ? 'bold' : 'semibold'}
                    style={{
                      color:
                        marker === 'current'
                          ? colors.brand.primary
                          : upcoming
                            ? colors.grey.placeholder
                            : colors.neutral.ink,
                    }}
                  >
                    {/* The timeline names the step itself: "Finished", not the "Payment due" label. */}
                    {quote && isQuoteStep(s.status) ? t(`quote.steps.${s.status}`) : tc(`bookingStatus.${s.status}`)}
                  </Text>
                  {line && (
                    <Text
                      variant="micro"
                      style={{ color: upcoming ? colors.grey.placeholder : colors.neutral.muted }}
                    >
                      {line}
                    </Text>
                  )}
                </View>
              </View>
            );
          })}
        </View>
      )}
    </View>
  );
}

type Marker = 'done' | 'current' | 'upcoming';
const MARKER = 18;

/** Timeline Step markers (Figma): a ticked Iris circle, an Iris ring with a dot, or a grey ring. */
function StepMarker({ marker }: { marker: Marker }) {
  return (
    <View testID={`marker-${marker}`}>
      <Svg
        width={MARKER}
        height={MARKER}
        viewBox="0 0 18 18"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        {marker === 'done' ? (
          <>
            <Circle cx={9} cy={9} r={9} fill={colors.brand.primary} />
            <Path
              d="M6 9.7L8.2 12L12.2 7"
              fill="none"
              stroke={colors.neutral.white}
              strokeWidth={1.6}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </>
        ) : marker === 'current' ? (
          <>
            <Circle
              cx={9}
              cy={9}
              r={8.5}
              fill={colors.neutral.white}
              stroke={colors.brand.primary}
              strokeWidth={1}
            />
            <Circle cx={9} cy={9} r={3.5} fill={colors.brand.primary} />
          </>
        ) : (
          <Circle
            cx={9}
            cy={9}
            r={8}
            fill={colors.neutral.white}
            stroke={colors.grey.disabled}
            strokeWidth={1}
          />
        )}
      </Svg>
    </View>
  );
}

const QUOTE_STEPS = ['quote_requested', 'quote_sent', 'deposit_due', 'booked', 'on_progress', 'finished', 'completed'] as const;
const isQuoteStep = (s: string): s is (typeof QUOTE_STEPS)[number] => (QUOTE_STEPS as readonly string[]).includes(s);

const AHEAD = ['booked', 'on_the_way', 'on_progress', 'finished', 'completed'] as const;
const isAhead = (s: string): s is (typeof AHEAD)[number] =>
  (AHEAD as readonly string[]).includes(s);

const styles = StyleSheet.create({
  card: {
    padding: spacing[4],
    gap: spacing[3],
    borderRadius: radius.card,
    backgroundColor: colors.neutral.white,
    borderWidth: 1,
    borderColor: colors.neutral.line,
  },
  headText: { gap: 2 },
  segments: { flexDirection: 'row', gap: spacing[1] },
  segment: { flex: 1, height: 4, borderRadius: radius.full },
  toggle: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 2 },
  flip: { transform: [{ rotate: '180deg' }] },
  timeline: { marginTop: spacing[1] },
  row: { flexDirection: 'row', gap: spacing[3] },
  // The marker sits on the step name's line; the connector runs down to the next marker.
  rail: { width: MARKER, alignItems: 'center', paddingTop: 1 },
  connector: { flex: 1, width: 2 },
  rowText: { flex: 1, gap: 3 },
  rowGap: { paddingBottom: 14 },
});
