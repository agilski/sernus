import type { CustomerBookingDetail } from '@sernus/contracts';
import { formatDate, formatTime, isLocale } from '@sernus/i18n';
import { Button, FormBanner, StatusBadge, Text, TopBar, useShowSkeleton } from '@sernus/mobile-ui';
import { colors, formatRupiah, spacing } from '@sernus/ui-tokens';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BookingSummaryCard } from '@/components/booking-summary-card';
import { useBooking, useCancelBooking, useEvidence, useInvoice, useMyReview, usePaymentScreen, useRescheduleBooking, useTechnicianDidntCome } from '@/hooks/use-booking';
import { useNow } from '@/hooks/use-now';
import { useStartChat } from '@/hooks/use-start-chat';
import { useCategories, useProviderProfile } from '@/hooks/use-providers';
import { useTracking } from '@/hooks/use-tracking';
import { dateOn } from '@/utils/booking-dates';
import { detailActions, detailState, type ActionKey, type DetailAction, type DetailState } from '@/utils/booking-detail';
import { finishedActions, finishedPayment, type FinishedPayment } from '@/utils/payment-state';
import { deviceTimeZone } from '@/utils/clock';
import { problemOf } from '@/utils/problem';

import { DoerCard } from './doer-card';
import { EvidenceCard, NoteCard } from './evidence-card';
import { InvoiceCard, QuestionsCard, type InvoiceChip } from './invoice-card';
import { PaymentCard } from './payment-card';
import { MyReviewCard, ReceiptCard } from './review-card';
import { LiveLocationCard } from './live-location-card';
import { ProgressCard } from './progress-card';
import { RequestedCard } from './requested-card';
import { ActionButton, type ActionLook } from '@/components/action-button';
import { CancelSheet, LateSheet, RescheduleSheet } from './sheets';
import { DetailSkeleton } from './detail-skeleton';
import { StatusBanner } from './status-banner';

type Open = 'cancel' | 'reschedule' | 'late' | null;
type Look = ActionLook;

/** The API's refusal, in the customer's words (the server decides; the app only explains). */
const REFUSALS: Record<string, string> = {
  BOOKING_LOCKED: 'locked',
  CONFLICT: 'changed',
  INVALID_TRANSITION: 'changed',
  USE_DECLINE: 'changed',
  NO_RESCHEDULE_REQUEST: 'changed',
  RESCHEDULE_EXPIRED: 'changed',
  RESCHEDULE_PENDING: 'requestWaiting',
  SAME_TIME: 'sameTime',
  SLOT_TAKEN: 'slotTaken',
  SLOT_NOT_OFFERED: 'notOffered',
  NO_SHOW_TOO_EARLY: 'tooEarly',
};

/** Free changes until 2 hours before; then none; during the job, settle extras with the doer. */
function noteOf(state: DetailState): 'freeChanges' | 'noChanges' | 'confirmExtras' | null {
  switch (state) {
    case 'pending':
    case 'booked':
    case 'rescheduleDeclined':
      return 'freeChanges';
    case 'bookedLocked':
    case 'rescheduleExpired':
    case 'technicianLate':
    case 'onTheWay':
      return 'noChanges';
    case 'onProgress':
      return 'confirmExtras';
    default:
      return null;
  }
}

/** The invoice card's chip for where paying stands (C03 5 Waiting, 5e, 5f; 6 Paid). */
function chipOf(status: string, pay: FinishedPayment | null): InvoiceChip | null {
  if (status === 'completed') return 'paid';
  switch (pay?.kind) {
    case 'waitingInvoice':
      return 'notReady';
    case 'cashWaiting':
      return 'cashConfirmed';
    case 'cashNotReceived':
      return 'cashReview';
    default:
      return null;
  }
}

/**
 * C03 Booking Detail: the status banner, "Step N of 6" with its timeline, who is coming, the booking
 * (layout A, "Estimated total"), and the actions this state allows: reschedule, cancel, "Technician
 * didn't come", book again, and Message / Chat (the thread with the business, 15.6). From Finished on: the work
 * evidence, the doer's note, the final invoice and where paying stands (15.8).
 */
export function BookingDetailScreen({ id }: { id: string }) {
  const { t, i18n } = useTranslation('customer');
  const { t: tc } = useTranslation('common');
  const locale = isLocale(i18n.language) ? i18n.language : 'en';
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const zone = deviceTimeZone();
  const booking = useBooking(id);
  const b = booking.data;
  const profile = useProviderProfile(b?.provider.orgId ?? '', null, { enabled: !!b });
  const categories = useCategories().data ?? [];
  // Banners count down while the booking can still change on its own (and Running late counts up).
  // Finished too: the reminder count and "We reminded them at …" move with the clock.
  const now = useNow(b?.status === 'pending' || b?.status === 'booked' || b?.status === 'on_the_way' || b?.status === 'finished');
  const afterWork = b?.status === 'finished' || b?.status === 'completed';
  const invoice = useInvoice(id, { enabled: afterWork });
  // Completed too: the Receipt comes from the confirmed payment.
  const payScreen = usePaymentScreen(id, { enabled: afterWork });
  const myReview = useMyReview(id, { enabled: b?.status === 'completed' });
  const evidence = useEvidence(id, { enabled: afterWork });
  const trip = useTracking(id, { enabled: b?.status === 'on_the_way' });
  const cancel = useCancelBooking(id);
  const reschedule = useRescheduleBooking(id);
  const late = useTechnicianDidntCome(id);
  const [open, setOpen] = useState<Open>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const chat = useStartChat();

  const back = () => (router.canGoBack() ? router.back() : router.navigate('/bookings'));
  // First load, or loading again after Try again on a failed one: a skeleton once past 300 ms.
  const skeleton = useShowSkeleton(!b && !(booking.isError && !booking.isFetching));

  if (!b) {
    const notFound = problemOf(booking.error)?.code === 'NOT_FOUND';
    return (
      <View style={[styles.screen, { paddingTop: insets.top }]}>
        <TopBar backLabel={tc('auth.back')} onBack={back} />
        {booking.isError && !booking.isFetching ? (
          <View style={styles.center}>
            <View style={styles.problem}>
              <FormBanner tone="problem" message={notFound ? t('bookingDetail.notFound') : t('bookingDetail.loadFailed')} />
              {!notFound && <Button variant="secondary" label={t('bookingDetail.tryAgain')} onPress={() => void booking.refetch()} />}
            </View>
          </View>
        ) : skeleton ? (
          <DetailSkeleton />
        ) : null}
      </View>
    );
  }

  const providerName = b.provider.name ?? profile.data?.name ?? '';
  const doer = categories.find((c) => c.id === profile.data?.categoryId)?.doerTitle ?? 'technician';
  const state = detailState(b, now);
  // Finished: nothing about paying shows until the invoice has answered (sent, or not yet).
  const pay = state === 'finished' && invoice.isSuccess ? finishedPayment(invoice.data, payScreen.data ?? null, now) : null;
  const amountDue = payScreen.data?.amount ?? invoice.data?.balance ?? 0;
  // Leave a review only while its 30 days last and nothing is written yet (6d: Book again alone).
  const mine = myReview.data ?? null;
  const canReview = mine !== null && mine.review === null && mine.openUntil !== null && now < Date.parse(mine.openUntil);
  const actions: DetailAction[] = (state === 'finished' ? finishedActions(pay).map((key) => ({ key, enabled: true })) : detailActions(state, b, now)).filter(
    (a) => a.key !== 'review' || canReview,
  );
  const receipt = b.status === 'completed' ? (payScreen.data?.payments.find((p) => p.status === 'confirmed') ?? null) : null;
  const reviewOpen = () => router.push({ pathname: '/review/[id]', params: { id: b.id } });
  const finishedAt = b.timeline.find((s) => s.status === 'finished')?.at ?? null;
  const shownPayment = pay?.kind === 'submitted' || pay?.kind === 'rejected' ? pay.payment : null;
  const note = noteOf(state);
  const serviceLabel = b.services.length > 1 ? t('bookingDetail.serviceMore', { service: b.services[0].title, count: b.services.length - 1 }) : b.service.title;
  const when = (iso: string) => t('bookingDetail.when', { date: formatDate(dateOn(iso, zone), locale), time: formatTime(iso, locale, zone) });

  const refused = (error: unknown) => {
    setOpen(null);
    const code = problemOf(error)?.code ?? 'FAILED';
    const key = REFUSALS[code];
    setBanner(key ? t(`bookingDetail.errors.${key}` as 'bookingDetail.errors.locked') : code === 'OFFLINE' ? tc('auth.offline') : tc('auth.failed'));
  };
  const done = () => {
    setOpen(null);
    setBanner(null);
  };

  const press: Record<ActionKey, () => void> = {
    cancel: () => setOpen('cancel'),
    reschedule: () => setOpen('reschedule'),
    askAgain: () => setOpen('reschedule'),
    technicianDidntCome: () => setOpen('late'),
    message: () => chat.start(b.provider.orgId),
    chatProvider: () => chat.start(b.provider.orgId),
    review: reviewOpen,
    findAnother: () => router.navigate('/providers'),
    // C03 Payment; the report opens with reports (15.10).
    pay: () => router.push({ pathname: '/pay/[id]', params: { id: b.id } }),
    uploadProof: () => router.push({ pathname: '/pay/[id]', params: { id: b.id } }),
    viewReport: () => router.push('/coming-soon'),
    bookAgain: () => router.push({ pathname: '/book/[id]', params: { id: b.provider.orgId, ...(b.service.id ? { serviceId: b.service.id } : {}) } }),
  };

  const labelOf = (key: ActionKey): string => {
    switch (key) {
      case 'cancel':
        return state === 'pending' || state === 'rescheduleDeclined' ? t('bookingDetail.actions.cancelBooking') : t('bookingDetail.actions.cancel');
      case 'chatProvider':
        return t('bookingDetail.actions.chatProvider', { provider: providerName });
      case 'technicianDidntCome':
        return t('bookingDetail.actions.didntCome', { doer: t(`bookingDetail.doerTitle.${doer}`) });
      case 'pay':
        return t('bookingDetail.actions.pay', { amount: formatRupiah(amountDue) });
      default:
        return t(`bookingDetail.actions.${key}`);
    }
  };

  const lookOf = (key: ActionKey): Look => {
    switch (key) {
      case 'cancel':
        return 'secondaryDanger';
      case 'technicianDidntCome':
        return 'outlineDanger';
      case 'findAnother':
      case 'review':
      case 'viewReport':
        return 'secondary';
      case 'chatProvider':
        // Finished (5c–5e): an outline button beside or instead of the main action.
        return state === 'finished' ? 'secondary' : 'primary';
      case 'message':
        return state === 'pending' ? 'secondary' : 'primary';
      default:
        return 'primary';
    }
  };

  // Three buttons (2b): the greyed pair on one row, Message under them. "Technician didn’t come" is too
  // long for half the width, so that pair stacks (2e).
  // Finished with a rejected proof stacks too, main action on top (C03 Finished as built, 1 Jan 2027).
  const stacked = actions.some((a) => a.key === 'technicianDidntCome' || a.key === 'uploadProof');
  const rows: DetailAction[][] = stacked
    ? (state === 'finished' ? [...actions].reverse() : actions).map((a) => [a])
    : actions.length > 2
      ? [actions.slice(0, 2), actions.slice(2)]
      : [actions];

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <TopBar backLabel={tc('auth.back')} onBack={back} title={b.referenceNo} trailing={<StatusBadge status={b.status} />} />
      <ScrollView contentContainerStyle={styles.scroll}>
        {banner && <FormBanner tone="problem" message={banner} />}
        {chat.failed && <FormBanner tone="problem" message={t('chat.thread.errors.openFailed')} />}
        <StatusBanner
          state={state}
          booking={b}
          now={now}
          providerName={providerName}
          doer={doer}
          locale={locale}
          zone={zone}
          trip={trip.data}
          onChat={() => chat.start(b.provider.orgId)}
          pay={pay}
          amount={amountDue}
          methods={payScreen.data?.methods}
        />
        {state === 'rescheduleRequested' && b.reschedule && <RequestedCard current={when(b.startsAt)} next={when(b.reschedule.startsAt)} />}
        <ProgressCard booking={b} providerName={providerName} serviceLabel={serviceLabel} doer={doer} locale={locale} zone={zone} />
        {state === 'onTheWay' && <LiveLocationCard trip={trip.data} address={b.address} name={b.operator?.name ?? t(`bookingDetail.yourDoer.${doer}`)} locale={locale} zone={zone} onOpen={() => router.push({ pathname: '/live-map/[id]', params: { id: b.id } })} />}
        {b.status !== 'cancelled' && <DoerCard name={b.operator?.name ?? null} doer={doer} providerName={providerName} />}
        <BookingSummaryCard
          key={b.status}
          closable={{ startOpen: b.status === 'pending' || b.status === 'booked' }}
          providerName={providerName}
          typeLabel={t('bookingDetail.standard')}
          startsAt={b.startsAt}
          endsAt={b.endsAt}
          allDay={b.allDay}
          address={b.address}
          services={b.services}
          total={b.total}
          totalLabel={t('bookingDetail.estimatedTotal')}
          locale={locale}
          zone={zone}
        />
        {evidence.data && <EvidenceCard evidence={evidence.data} />}
        {evidence.data?.note ? <NoteCard note={evidence.data.note} doer={doer} author={b.operator?.name ?? null} /> : null}
        {(pay || (b.status === 'completed' && invoice.data)) && (
          <InvoiceCard invoice={invoice.data ?? null} chip={chipOf(b.status, pay)} providerName={providerName} finishedOn={finishedAt ? dateOn(finishedAt, zone) : null} locale={locale} />
        )}
        {shownPayment && <PaymentCard payment={shownPayment} locale={locale} zone={zone} />}
        {receipt && <ReceiptCard payment={receipt} locale={locale} zone={zone} />}
        {mine?.review && (
          <>
            <MyReviewCard
              review={mine.review}
              providerName={providerName}
              now={now}
              locale={locale}
              zone={zone}
              onEdit={reviewOpen}
              onDelete={() => router.push({ pathname: '/review/[id]', params: { id: b.id, delete: '1' } })}
            />
            {!mine.review.hidden && !mine.review.sernus && now < Date.parse(mine.review.editableUntil) && (
              <Text variant="caption" tone="muted" style={styles.note}>
                {t('bookingDetail.myReview.changeWindow')}
              </Text>
            )}
          </>
        )}
        {(pay?.kind === 'waitingInvoice' || pay?.kind === 'due') && (
          <QuestionsCard
            title={pay.kind === 'waitingInvoice' ? t('bookingDetail.invoice.questionsWork') : t('bookingDetail.invoice.questions')}
            chatLabel={t('bookingDetail.actions.chatProvider', { provider: providerName })}
            onChat={() => chat.start(b.provider.orgId)}
          />
        )}
        {note && (
          <Text variant="caption" tone="muted" style={styles.note}>
            {t(`bookingDetail.note.${note}`, { doer: t(`bookingDetail.doer.${doer}`) })}
          </Text>
        )}
      </ScrollView>
      {actions.length > 0 ? (
        <View testID="detail-actions" style={[styles.footer, { paddingBottom: insets.bottom + spacing[3] }]}>
          {rows.map((row, i) => (
            <View key={i} testID={`detail-actions-row-${i}`} style={styles.row}>
              {row.map((a) => (
                <ActionButton key={a.key} label={labelOf(a.key)} look={lookOf(a.key)} enabled={a.enabled} onPress={press[a.key]} />
              ))}
            </View>
          ))}
        </View>
      ) : (
        <View style={{ height: insets.bottom }} />
      )}
      <CancelSheet
        open={open === 'cancel'}
        onClose={() => setOpen(null)}
        busy={cancel.isPending}
        providerName={providerName}
        onConfirm={(reason) => cancel.mutate({ version: b.version, reason }, { onSuccess: done, onError: refused })}
      />
      <RescheduleSheet
        open={open === 'reschedule'}
        onClose={() => setOpen(null)}
        busy={reschedule.isPending}
        booking={b}
        providerId={b.provider.orgId}
        providerName={providerName}
        locale={locale}
        zone={zone}
        onConfirm={(body) => reschedule.mutate({ version: b.version, ...body } as Parameters<typeof reschedule.mutate>[0], { onSuccess: done, onError: refused })}
      />
      <LateSheet
        open={open === 'late'}
        onClose={() => setOpen(null)}
        busy={late.isPending}
        booking={b as CustomerBookingDetail}
        doer={doer}
        providerName={providerName}
        onConfirm={() => late.mutate({ version: b.version }, { onSuccess: done, onError: refused })}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.neutral.bg },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing[4] },
  problem: { alignSelf: 'stretch', gap: spacing[3] },
  scroll: { padding: spacing[4], gap: spacing[3] },
  note: { textAlign: 'center' },
  footer: { paddingHorizontal: spacing[4], paddingTop: spacing[3], gap: spacing[2], backgroundColor: colors.neutral.white, borderTopWidth: 1, borderTopColor: colors.neutral.line },
  row: { flexDirection: 'row', gap: spacing[3] },
});
