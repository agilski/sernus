import type { CustomerBookingDetail, DoerTitle, TrackingView } from '@sernus/contracts';
import { formatDate, formatDateTime, formatTime, type Locale } from '@sernus/i18n';
import { Text } from '@sernus/mobile-ui';
import { colors, radius, spacing } from '@sernus/ui-tokens';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { dateOn } from '@/utils/booking-dates';
import { hoursAndMinutes, type DetailState } from '@/utils/booking-detail';
import { RUNNING_LATE_AFTER_MINUTES } from '@sernus/contracts';

const HOUR_MS = 3_600_000;

export interface StatusBannerProps {
  state: DetailState;
  booking: CustomerBookingDetail;
  now: number;
  providerName: string;
  doer: DoerTitle;
  locale: Locale;
  zone: string;
  /** On the way: the live trip (arrival time, location unavailable, running late). */
  trip?: TrackingView;
  /** Running late's Chat. */
  onChat?: () => void;
}

/** Each state's banner colours: the status's own, amber for the waits that need an eye (2d, 2e), grey once a request expired (2f). */
function looksOf(state: DetailState, b: CustomerBookingDetail, trip?: TrackingView) {
  if (state === 'onTheWay' && trip?.runningLate) return colors.countdown;
  switch (state) {
    case 'rescheduleRequested':
    case 'technicianLate':
      return colors.countdown;
    case 'rescheduleExpired':
      return colors.bookingStatus.pending;
    default:
      return colors.bookingStatus[b.status];
  }
}

/** The coloured box under the top bar (C03 Status banner): what is happening now and what comes next. */
export function StatusBanner({ state, booking: b, now, providerName: provider, doer, locale, zone, trip, onChat }: StatusBannerProps) {
  const { t } = useTranslation('customer');
  const time = (iso: string) => formatTime(iso, locale, zone);
  const day = (iso: string) => formatDate(dateOn(iso, zone), locale);
  const when = (iso: string) => t('bookingDetail.when', { date: day(iso), time: time(iso) });
  const name = b.operator?.name ?? t(`bookingDetail.yourDoer.${doer}`);

  const shortWait = (ms: number) => {
    const { hours, minutes } = hoursAndMinutes(ms);
    return hours >= 1 ? t('bookingDetail.wait.short', { hours }) : t('bookingDetail.wait.minutes', { minutes });
  };
  const longWait = (ms: number) => {
    const { hours, minutes } = hoursAndMinutes(ms);
    if (hours === 0) return t('bookingDetail.wait.minutes', { minutes });
    return minutes === 0 ? t('bookingDetail.wait.hours', { hours }) : t('bookingDetail.wait.long', { hours, minutes });
  };

  const text = ((): { title: string; body?: string } => {
    const start = Date.parse(b.startsAt);
    switch (state) {
      case 'pending':
        return { title: t('bookingDetail.banner.pendingTitle'), body: b.confirmBy ? t('bookingDetail.banner.pendingBody', { wait: shortWait(Date.parse(b.confirmBy) - now) }) : undefined };
      case 'booked':
        return { title: t('bookingDetail.banner.bookedTitle', { provider }), body: t('bookingDetail.banner.bookedBody', { date: day(b.startsAt), time: time(b.startsAt) }) };
      case 'bookedLocked':
        return {
          title: now < start ? t('bookingDetail.banner.lockedTitle', { wait: longWait(start - now) }) : t('bookingDetail.banner.startedTitle'),
          body: t('bookingDetail.banner.lockedBody'),
        };
      case 'rescheduleRequested':
        return {
          title: t('bookingDetail.banner.requestedTitle', { provider }),
          body: b.reschedule
            ? t('bookingDetail.banner.requestedBody', { provider, next: when(b.reschedule.startsAt), current: when(b.startsAt), answerBy: time(b.reschedule.answerBy) })
            : undefined,
        };
      case 'rescheduleDeclined':
        return {
          title: t('bookingDetail.banner.declinedTitle', { date: day(b.startsAt) }),
          body: t('bookingDetail.banner.declinedBody', { provider, time: time(b.startsAt), deadline: time(new Date(start - 2 * HOUR_MS).toISOString()) }),
        };
      case 'rescheduleExpired':
        return { title: t('bookingDetail.banner.expiredTitle'), body: t('bookingDetail.banner.expiredBody', { provider, when: when(b.startsAt) }) };
      case 'technicianLate':
        return { title: t('bookingDetail.banner.lateTitle', { name }), body: t('bookingDetail.banner.lateBody', { time: time(b.startsAt), doer: t(`bookingDetail.doer.${doer}`) }) };
      case 'onTheWay': {
        if (trip?.runningLate) {
          // Due at the later of the first arrival time and the start: running late is 30 minutes past that.
          const due = Date.parse(trip.lateAt) - RUNNING_LATE_AFTER_MINUTES * 60_000;
          const minutes = Math.max(0, Math.floor((now - due) / 60_000));
          return { title: t('bookingDetail.banner.runningLateTitle'), body: t('bookingDetail.banner.runningLateBody', { name, time: time(new Date(due).toISOString()), minutes, provider }) };
        }
        const eta = trip?.etaAt;
        const stale = !!trip?.stale && !!trip.lastPoint;
        const body = stale ? (eta ? t('bookingDetail.banner.onTheWayStale', { time: time(eta) }) : t('bookingDetail.banner.onTheWayStaleNoEta')) : eta ? t('bookingDetail.banner.onTheWayBody', { time: time(eta) }) : undefined;
        return { title: t('bookingDetail.banner.onTheWayTitle', { name }), body };
      }
      case 'onProgress': {
        const started = b.timeline.find((s) => s.status === 'on_progress')?.at;
        return { title: t('bookingDetail.banner.onProgressTitle'), body: started ? t('bookingDetail.banner.onProgressBody', { start: time(started), end: time(b.endsAt) }) : undefined };
      }
      case 'finished':
        return { title: t('bookingDetail.banner.finishedTitle'), body: t('bookingDetail.banner.finishedBody') };
      case 'completed': {
        const paid = b.timeline.find((s) => s.status === 'completed')?.at;
        return { title: t('bookingDetail.banner.completedTitle'), body: paid ? t('bookingDetail.banner.completedBody', { when: formatDateTime(paid, locale, zone) }) : undefined };
      }
      case 'cancelled': {
        const c = b.cancellation;
        if (!c) return { title: t('bookingDetail.banner.cancelled.by_customer.title'), body: t('bookingDetail.banner.notCharged') };
        const key = `bookingDetail.banner.cancelled.${c.kind}` as const;
        const title = t(`${key}.title`, { provider });
        // A provider's cancel or decline without words says only that nothing was charged.
        if ((c.kind === 'by_provider' || c.kind === 'declined') && !c.reason) return { title, body: t('bookingDetail.banner.notCharged') };
        const reason = c.kind === 'by_customer' ? (c.reasonCode ? t(`bookingDetail.cancel.reasons.${c.reasonCode}`) : (c.reason ?? '')) : (c.reason ?? '');
        return {
          title,
          body: t(`${key}.body`, { provider, reason, reference: b.referenceNo, name: c.by.name ?? name, address: b.address.address, time: time(c.at) }),
        };
      }
    }
  })();

  const { fg, bg } = looksOf(state, b, trip);
  // C03 On the way frames outline the banner: orchid while on the way, amber once running late.
  const outline = state === 'onTheWay' ? { borderWidth: 1, borderColor: trip?.runningLate ? colors.amber.border : colors.orchid.border } : null;
  const chat = state === 'onTheWay' && trip?.runningLate && onChat;
  return (
    <View testID="status-banner" accessibilityRole="summary" style={[styles.banner, { backgroundColor: bg }, outline]}>
      <View style={styles.text}>
        <Text variant="label" weight="bold" style={{ color: fg }}>
          {text.title}
        </Text>
        {text.body ? (
          <Text variant="caption" style={{ color: fg }}>
            {text.body}
          </Text>
        ) : null}
      </View>
      {chat ? (
        <Pressable accessibilityRole="button" onPress={onChat} hitSlop={spacing[2]} style={[styles.action, { borderColor: fg }]}>
          <Text variant="label" weight="bold" style={{ color: fg }}>
            {t('bookingDetail.banner.chat')}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  banner: { borderRadius: radius.card, padding: spacing[4], flexDirection: 'row', alignItems: 'center', gap: spacing[3] },
  text: { flex: 1, gap: spacing[1] },
  // Figma 3b: a white pill outlined in the banner's text colour.
  action: { backgroundColor: colors.neutral.white, borderWidth: 1, borderRadius: radius.full, paddingHorizontal: spacing[3], paddingVertical: spacing[1] },
});
