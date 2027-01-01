import { CUSTOMER_PAY_REMINDER_HOURS, type CustomerBookingDetail, type DoerTitle, type PaymentMethod, type TrackingView } from '@sernus/contracts';
import { formatDate, formatDateTime, formatTime, type Locale } from '@sernus/i18n';
import { Text } from '@sernus/mobile-ui';
import { colors, formatRupiah, radius, spacing } from '@sernus/ui-tokens';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { dateOn } from '@/utils/booking-dates';
import { hoursAndMinutes, type DetailState } from '@/utils/booking-detail';
import type { FinishedPayment } from '@/utils/payment-state';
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
  /** Finished: where paying stands (null while the invoice loads), what to pay and how it can be paid. */
  pay?: FinishedPayment | null;
  amount?: number;
  methods?: readonly PaymentMethod[];
}

/** Each state's banner colours: the status's own, amber for the waits that need an eye (2d, 2e), grey once a request expired (2f). */
function looksOf(state: DetailState, b: CustomerBookingDetail, trip?: TrackingView, pay?: FinishedPayment | null) {
  if (state === 'onTheWay' && trip?.runningLate) return colors.countdown;
  if (state === 'finished') {
    // 5i amber after a reminder, 5c/5e grey while waiting on the provider, 5d/5f red when it went wrong.
    switch (pay?.kind) {
      case 'due':
        if (pay.reminders > 0) return colors.countdown;
        break;
      case 'submitted':
      case 'cashWaiting':
        return colors.bookingStatus.pending;
      case 'rejected':
      case 'cashNotReceived':
        return { fg: colors.tone.problem.text, bg: colors.tone.problem.bg };
    }
  }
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
export function StatusBanner({ state, booking: b, now, providerName: provider, doer, locale, zone, trip, onChat, pay, amount = 0, methods = [] }: StatusBannerProps) {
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
      case 'finished': {
        const due = formatRupiah(amount);
        switch (pay?.kind) {
          case 'waitingInvoice':
            return { title: t('bookingDetail.banner.finishedTitle'), body: t('bookingDetail.banner.preparingBody', { provider }) };
          case 'due': {
            if (pay.reminders === 0) break;
            const all = methods.includes('bank_transfer') && methods.includes('qris') && methods.includes('cash');
            return {
              title: t('bookingDetail.banner.reminderTitle', { count: pay.reminders, total: CUSTOMER_PAY_REMINDER_HOURS.length }),
              body: t(all ? 'bookingDetail.banner.reminderBody' : 'bookingDetail.banner.reminderBodyShort', { amount: due, provider }),
            };
          }
          case 'submitted':
            return {
              title: t('bookingDetail.banner.submittedTitle'),
              body: pay.remindedAt ? t('bookingDetail.banner.submittedReminded', { provider, time: time(pay.remindedAt) }) : t('bookingDetail.banner.submittedBody', { provider }),
            };
          case 'rejected': {
            const r = pay.payment.rejection;
            const note = r?.note;
            return {
              title: r && r.reason !== 'other' ? t('bookingDetail.banner.rejectedTitle', { reason: t(`bookingDetail.banner.rejectReasons.${r.reason}`) }) : t('bookingDetail.banner.rejectedTitlePlain'),
              body: note ? t('bookingDetail.banner.rejectedNote', { provider, note, amount: due }) : t('bookingDetail.banner.rejectedBody', { amount: due }),
            };
          }
          case 'cashWaiting':
            return { title: t('bookingDetail.banner.cashWaitingTitle', { name }), body: t('bookingDetail.banner.cashWaitingBody', { name, amount: formatRupiah(pay.payment.amount) }) };
          case 'cashNotReceived':
            return { title: t('bookingDetail.banner.cashNotReceivedTitle', { name }), body: t('bookingDetail.banner.cashNotReceivedBody', { name, amount: formatRupiah(pay.payment.amount) }) };
        }
        return { title: t('bookingDetail.banner.finishedTitle'), body: t('bookingDetail.banner.finishedBody') };
      }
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

  const { fg, bg } = looksOf(state, b, trip, pay);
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
