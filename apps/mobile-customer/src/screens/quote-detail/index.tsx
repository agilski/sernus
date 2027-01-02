import { quoteDeadline, localized, type CustomerBookingDetail, type CustomerCancelReason, type InvoiceView, type PaymentView, type RefundView } from '@sernus/contracts';
import { formatDate, formatDateTime, formatTime, isLocale, type Locale } from '@sernus/i18n';
import { Button, FormBanner, StatusBadge, Text, TopBar, useShowSkeleton } from '@sernus/mobile-ui';
import { colors, formatRupiah, radius, spacing } from '@sernus/ui-tokens';
import * as Crypto from 'expo-crypto';
import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ActionButton } from '@/components/action-button';
import { useAcceptQuote, useBooking, useCancelBooking, useEvidence, useInvoice, useMyReview, usePaymentScreen, useRefund } from '@/hooks/use-booking';
import { useMessageProvider } from '@/hooks/use-chats';
import { useNow } from '@/hooks/use-now';
import { useCategories, useProviderProfile } from '@/hooks/use-providers';
import { useStartChat } from '@/hooks/use-start-chat';
import { Sheet as InfoSheet } from '@/components/sheet';
import { dateOn } from '@/utils/booking-dates';
import { deviceTimeZone } from '@/utils/clock';
import { finishedPayment, type FinishedPayment } from '@/utils/payment-state';
import { problemOf } from '@/utils/problem';
import { canCancelBooked, quoteStateOf, type QuoteState } from '@/utils/quote-detail';
import { budgetText, quoteDates } from '@/utils/quote-form';

import { DetailSkeleton } from '../booking-detail/detail-skeleton';
import { EvidenceCard, NoteCard } from '../booking-detail/evidence-card';
import { PaymentCard } from '../booking-detail/payment-card';
import { ProgressCard } from '../booking-detail/progress-card';
import { MyReviewCard } from '../booking-detail/review-card';
import { CancelSheet } from '../booking-detail/sheets';
import { BookedTermsCard, DepositCard, MoneyCard, PicCard, QuoteCard, QuoteReceiptCard, RefundCard, RefundProofCard, TermsCard, type MoneyLine } from './quote-cards';
import { AcceptSheet, ChangesSheet, type AcceptProblem, type ChangesProblem } from './quote-sheets';

type Sheet = 'withdraw' | 'decline' | 'accept' | 'changes' | 'cancelDeposit' | 'cancelOrChange' | null;
interface AcceptSnapshot {
  version: number;
  revision: number;
  deposit: number | null;
  terms: string;
}

/**
 * C06 Quote Detail (roadmap 15.9, parts 1-3): 1 Requested (Edit, Withdraw request), 2 Quote received
 * (the quote, deposit and terms; Accept with the terms, Request changes as a chat message, Decline),
 * 3 Deposit due, review and rejected (Pay deposit, Cancel booking), 4 Booked (the person in charge,
 * the money, the terms, Cancel or change), 5 On progress, 6 Finished (balance due, review, rejected),
 * 7 Completed (the receipt, Leave a review), 8 Expired, 9 No response and 9b Declined. The other
 * cancellations show Coming soon until part 4.
 */
export function QuoteDetailScreen({ id }: { id: string }) {
  const { t, i18n } = useTranslation('customer');
  const { t: tc } = useTranslation('common');
  const locale: Locale = isLocale(i18n.language) ? i18n.language : 'en';
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const zone = deviceTimeZone();
  const booking = useBooking(id);
  const b = booking.data;
  const profile = useProviderProfile(b?.provider.orgId ?? '', null, { enabled: !!b });
  const categories = useCategories().data ?? [];
  const cancel = useCancelBooking(id);
  const accept = useAcceptQuote(id);
  const message = useMessageProvider();
  const chat = useStartChat();
  const status = b?.status;
  // Finished counts down to the payment reminders; the rest only needs the time once.
  // Booked without a deposit too: Cancel booking closes 2 hours before the first day.
  const now = useNow(status === 'finished' || status === 'booked');
  const afterWork = status === 'finished' || status === 'completed';
  const payScreen = usePaymentScreen(id, { enabled: status === 'deposit_due' || afterWork });
  const invoice = useInvoice(id, { enabled: afterWork });
  const evidence = useEvidence(id, { enabled: afterWork });
  const myReview = useMyReview(id, { enabled: status === 'completed' });
  // Cancelled after the deposit was paid: the provider cancelled with a refund (or none).
  const refundQuery = useRefund(id, { enabled: status === 'cancelled' && !!b?.deposit?.paidAt });
  const [sheet, setSheet] = useState<Sheet>(null);
  // A new sheet each time Accept opens, so the terms box starts unticked.
  const [acceptOpened, setAcceptOpened] = useState(0);
  const [acceptProblem, setAcceptProblem] = useState<AcceptProblem | null>(null);
  // The quote as it was when Accept opened: the sheet shows it and Accept sends its version and revision,
  // so a revision loaded meanwhile is refused as stale instead of accepted with terms never shown.
  const [acceptFor, setAcceptFor] = useState<AcceptSnapshot | null>(null);
  const [changes, setChanges] = useState('');
  const [changesProblem, setChangesProblem] = useState<ChangesProblem | null>(null);
  // One key per write the customer confirmed: a retry of the same one reuses it, anything else gets a new one.
  const keys = useRef(new Map<string, string>());
  const keyFor = (body: unknown) => {
    const sent = JSON.stringify(body);
    const key = keys.current.get(sent) ?? Crypto.randomUUID();
    keys.current.set(sent, key);
    return key;
  };
  const [banner, setBanner] = useState<string | null>(null);
  const back = () => (router.canGoBack() ? router.back() : router.navigate('/bookings'));
  const skeleton = useShowSkeleton(!b && !(booking.isError && !booking.isFetching));

  if (!b) {
    return (
      <View style={[styles.screen, { paddingTop: insets.top }]}>
        <TopBar backLabel={tc('auth.back')} onBack={back} />
        {booking.isError && !booking.isFetching ? (
          <View style={styles.problem}>
            <FormBanner tone="problem" message={t('quote.loadFailed')} />
            <Button variant="secondary" label={t('quote.tryAgain')} onPress={() => void booking.refetch()} />
          </View>
        ) : skeleton ? (
          <DetailSkeleton />
        ) : null}
      </View>
    );
  }

  const providerName = b.provider.name ?? profile.data?.name ?? '';
  const doer = categories.find((c) => c.id === profile.data?.categoryId)?.doerTitle ?? 'technician';
  const state = quoteStateOf(b);
  const quote = b.quote;
  const when = (iso: string) => formatDateTime(iso, locale, zone);
  const day = (iso: string) => formatDate(dateOn(iso, zone), locale);
  // The payments of what is being paid now: the deposit before the work, the invoice after it.
  const screenNow = payScreen.data ?? null;
  const depositPayment =
    (state === 'deposit' || state === 'depositReview') && screenNow?.purpose === 'deposit' ? (screenNow.payments.find((p) => p.status !== 'voided') ?? null) : null;
  const depositRejected = state === 'deposit' && depositPayment?.status === 'rejected';
  const pay = state === 'finished' && invoice.isSuccess ? finishedPayment(invoice.data, screenNow?.purpose === 'invoice' ? screenNow : null, now) : null;
  const inv = invoice.data ?? null;
  const mine = myReview.data ?? null;
  const canReview = mine !== null && mine.review === null && mine.openUntil !== null && now < Date.parse(mine.openUntil);
  const firstDay = formatDate(quote?.schedule[0]?.date ?? dateOn(b.startsAt, zone), locale);
  const confirmed = state === 'completed' ? (screenNow?.payments.find((p) => p.status === 'confirmed') ?? null) : null;
  const completedAt = confirmed?.decidedAt ?? b.timeline.find((s) => s.status === 'completed')?.at ?? null;
  const shownPayment =
    state === 'depositReview' ? depositPayment : pay?.kind === 'submitted' || pay?.kind === 'rejected' || pay?.kind === 'cashWaiting' ? pay.payment : null;
  const moneyLines = (): MoneyLine[] => {
    const deposit = b.deposit;
    if (inv) {
      return [
        { label: t('quote.money.finalInvoice'), amount: inv.total },
        ...(inv.deposit > 0 ? [{ label: t('quote.money.depositPaid'), amount: inv.deposit }] : []),
        { label: t('quote.money.balanceDue'), amount: inv.balance, strong: true },
      ];
    }
    if (!deposit) return [{ label: t('quote.money.quoteTotal'), amount: quote?.total ?? b.total, strong: true }];
    return [
      { label: t('quote.money.quoteTotal'), amount: quote?.total ?? b.total },
      { label: t('quote.money.depositPaid'), amount: deposit.amount },
      { label: t('quote.money.balanceAfter'), amount: deposit.balance, strong: true },
    ];
  };
  const toPay = () => router.push({ pathname: '/pay/[id]', params: { id: b.id } });
  const refund = state === 'cancelled' ? (refundQuery.data ?? null) : null;
  const refundProof = refund?.status === 'refunded' && refund.proof?.status === 'ready' ? refund.proof.url : null;
  const cancelKind = b.cancellation?.kind ?? null;
  const failedText = (code: string) => (code === 'OFFLINE' ? tc('auth.offline') : code === 'FAILED' ? tc('auth.failed') : t('bookingDetail.errors.changed'));

  const cancelWith = (reason: CustomerCancelReason) =>
    cancel.mutate(
      { version: b.version, reason },
      {
        onSuccess: () => {
          setSheet(null);
          back();
        },
        onError: (error) => {
          setSheet(null);
          setBanner(failedText(problemOf(error)?.code ?? 'FAILED'));
        },
      },
    );

  const openAccept = () => {
    if (!quote) return;
    setAcceptFor({ version: b.version, revision: quote.revision, deposit: quote.deposit?.amount ?? null, terms: quote.terms.body });
    setAcceptProblem(null);
    setAcceptOpened((n) => n + 1);
    setSheet('accept');
  };
  const acceptQuote = () => {
    if (!acceptFor) return;
    const body = { version: acceptFor.version, revision: acceptFor.revision, termsAccepted: true as const };
    accept.mutate(
      { body, key: keyFor({ accept: body }) },
      {
        onSuccess: () => setSheet(null),
        onError: (error) => {
          const problem = problemOf(error);
          const code = problem?.code ?? 'FAILED';
          const dates = problem?.details.dates;
          if (code === 'QUOTE_DAYS_TAKEN') setAcceptProblem({ kind: 'daysTaken', days: Array.isArray(dates) ? dates.map((d) => formatDate(String(d), locale)) : [] });
          else if (code === 'QUOTE_REVISION_STALE') setAcceptProblem({ kind: 'stale' });
          else if (code === 'QUOTE_EXPIRED') setAcceptProblem({ kind: 'expired' });
          else if (code === 'PROVIDER_SUSPENDED') setAcceptProblem({ kind: 'provider' });
          else if (code === 'CUSTOMER_BANNED') setAcceptProblem({ kind: 'banned' });
          else setAcceptProblem({ kind: 'message', text: failedText(code) });
        },
      },
    );
  };
  const closeAccept = () => {
    setSheet(null);
    // A refusal means the quote changed (newer revision, expired, a day taken): show it as it is now.
    if (acceptProblem && acceptProblem.kind !== 'message') void booking.refetch();
  };

  const sendChanges = (confirmContact: boolean) => {
    const body = { kind: 'text' as const, body: changes.trim(), confirmContact };
    message.mutate(
      { orgId: b.provider.orgId, body, key: keyFor({ orgId: b.provider.orgId, body }) },
      {
        onSuccess: (thread) => {
          setSheet(null);
          setChanges('');
          setChangesProblem(null);
          router.push({ pathname: '/chat/[id]', params: { id: thread.id } });
        },
        onError: (error) => {
          const code = problemOf(error)?.code ?? 'FAILED';
          if (code === 'CONTACT_DETAILS') setChangesProblem({ kind: 'contact' });
          else if (code === 'CUSTOMER_BANNED') setChangesProblem({ kind: 'message', text: t('chat.thread.errors.banned') });
          else setChangesProblem({ kind: 'message', text: failedText(code) });
        },
      },
    );
  };

  const requestNew = () =>
    router.push({ pathname: '/request-quote/[id]', params: b.service.id && !b.brief?.custom ? { id: b.provider.orgId, serviceId: b.service.id } : { id: b.provider.orgId } });
  const chatButton = <ActionButton label={t('bookingDetail.actions.chatProvider', { provider: providerName })} look="secondary" onPress={() => chat.start(b.provider.orgId)} />;

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <TopBar backLabel={tc('auth.back')} onBack={back} title={b.referenceNo} trailing={<StatusBadge status={b.status} />} />
      <ScrollView contentContainerStyle={styles.scroll}>
        {banner && <FormBanner tone="problem" message={banner} />}
        {chat.failed && <FormBanner tone="problem" message={t('chat.thread.errors.openFailed')} />}
        <QuoteBanner
          state={state}
          booking={b}
          when={when}
          more={{ providerName, firstDay, day, locale, zone, depositPayment, depositRejected, pay, invoice: inv, amountDue: screenNow?.amount ?? inv?.balance ?? 0, completedAt, refund }}
        />
        <ProgressCard booking={b} providerName={providerName} serviceLabel={b.service.title} doer={doer} locale={locale} zone={zone} />
        {quote && (state === 'received' || state === 'expired') && (
          <>
            <QuoteCard quote={quote} locale={locale} />
            {state === 'received' && quote.deposit && <DepositCard deposit={quote.deposit} providerName={providerName} />}
            {state === 'received' && <TermsCard body={quote.terms.body} />}
          </>
        )}
        {(state === 'deposit' || state === 'depositReview') && quote?.deposit && <DepositCard deposit={quote.deposit} providerName={providerName} />}
        {(state === 'booked' || state === 'onProgress') && (
          <>
            <PicCard name={b.operator?.name ?? null} firstDay={firstDay} />
            <MoneyCard lines={moneyLines()} />
          </>
        )}
        {state === 'booked' && quote && <BookedTermsCard body={quote.terms.body} />}
        {refund && refund.status === 'refunded' && <RefundProofCard refund={refund} sentOn={refund.refundedAt ? day(refund.refundedAt) : null} />}
        {refund && refund.status !== 'refunded' && (
          <>
            <RefundCard refund={refund} cancelledOn={day(refund.cancelledAt)} />
            {quote && <BookedTermsCard body={quote.terms.body} cancelled />}
          </>
        )}
        {state === 'completed' && inv && (
          <QuoteReceiptCard deposit={inv.deposit} balance={inv.balance} total={inv.total} on={completedAt ? day(completedAt) : null} nothingLeft={inv.balance === 0} />
        )}
        {afterWork && evidence.data && <EvidenceCard evidence={evidence.data} />}
        {afterWork && evidence.data?.note ? <NoteCard note={evidence.data.note} doer="person_in_charge" author={b.operator?.name ?? null} /> : null}
        {state === 'finished' && pay && pay.kind !== 'waitingInvoice' && <MoneyCard lines={moneyLines()} />}
        {shownPayment && <PaymentCard payment={shownPayment} locale={locale} zone={zone} />}
        {mine?.review && (
          <MyReviewCard
            review={mine.review}
            providerName={providerName}
            now={now}
            locale={locale}
            zone={zone}
            onEdit={() => router.push({ pathname: '/review/[id]', params: { id: b.id } })}
            onDelete={() => router.push({ pathname: '/review/[id]', params: { id: b.id, delete: '1' } })}
          />
        )}
        <YourRequest booking={b} locale={locale} onEdit={state === 'requested' ? () => router.push({ pathname: '/edit-request/[id]', params: { id: b.id } }) : undefined} />
      </ScrollView>
      <View testID="quote-actions" style={[styles.footer, { paddingBottom: insets.bottom + spacing[3] }]}>
        {state === 'requested' && (
          <>
            <View style={styles.row}>{chatButton}</View>
            <View style={styles.row}>
              <ActionButton label={t('quote.withdraw.action')} look="secondaryDanger" onPress={() => setSheet('withdraw')} />
            </View>
          </>
        )}
        {state === 'received' && quote && (
          <>
            <View style={styles.row}>
              <ActionButton label={quote.deposit ? t('quote.actions.acceptPay') : t('quote.actions.accept')} look="primary" onPress={openAccept} />
            </View>
            <View style={styles.row}>
              <ActionButton
                label={t('quote.actions.requestChanges')}
                look="secondary"
                onPress={() => {
                  setChangesProblem(null);
                  setSheet('changes');
                }}
              />
              <ActionButton label={t('quote.actions.decline')} look="secondaryDanger" onPress={() => setSheet('decline')} />
            </View>
          </>
        )}
        {state === 'expired' && (
          <>
            <View style={styles.row}>
              <ActionButton label={t('quote.actions.requestNew')} look="primary" onPress={requestNew} />
            </View>
            <View style={styles.row}>{chatButton}</View>
          </>
        )}
        {state === 'deposit' && (
          <>
            <View style={styles.row}>
              <ActionButton label={depositRejected ? t('quote.actions.uploadProof') : t('quote.actions.payDeposit')} look="primary" onPress={toPay} />
            </View>
            <View style={styles.row}>
              {chatButton}
              <ActionButton label={t('quote.actions.cancelBooking')} look="secondaryDanger" onPress={() => setSheet('cancelDeposit')} />
            </View>
          </>
        )}
        {(state === 'depositReview' || state === 'onProgress') && <View style={styles.row}>{chatButton}</View>}
        {state === 'booked' && (
          <View style={styles.row}>
            {chatButton}
            {b.deposit ? (
              <ActionButton label={t('quote.actions.cancelOrChange')} look="secondary" onPress={() => setSheet('cancelOrChange')} />
            ) : (
              // Without a deposit the customer can still cancel, until 2 hours before the first day.
              <ActionButton label={t('quote.actions.cancelBooking')} look="secondaryDanger" enabled={canCancelBooked(b, now)} onPress={() => setSheet('cancelDeposit')} />
            )}
          </View>
        )}
        {state === 'finished' && (
          <>
            {(pay?.kind === 'due' || pay?.kind === 'rejected') && (
              <View style={styles.row}>
                <ActionButton label={pay.kind === 'due' ? t('quote.actions.payBalance') : t('quote.actions.uploadProof')} look="primary" onPress={toPay} />
              </View>
            )}
            <View style={styles.row}>{chatButton}</View>
          </>
        )}
        {state === 'completed' && (
          <>
            {canReview && (
              <View style={styles.row}>
                <ActionButton label={t('quote.actions.review')} look="primary" onPress={() => router.push({ pathname: '/review/[id]', params: { id: b.id } })} />
              </View>
            )}
            <View style={styles.row}>{chatButton}</View>
          </>
        )}
        {state === 'cancelled' && b.deposit?.paidAt && (
          <>
            {refundProof && (
              <View style={styles.row}>
                <ActionButton label={t('quote.actions.downloadProof')} look="secondary" onPress={() => void Linking.openURL(refundProof)} />
              </View>
            )}
            <View style={styles.row}>{chatButton}</View>
          </>
        )}
        {state === 'cancelled' && !b.deposit?.paidAt && (cancelKind === 'by_customer' || cancelKind === 'auto_cancelled') && (
          <>
            <View style={styles.row}>
              <ActionButton label={t('quote.actions.requestNew')} look="primary" onPress={requestNew} />
            </View>
            <View style={styles.row}>{chatButton}</View>
          </>
        )}
        {state === 'cancelled' && !b.deposit?.paidAt && cancelKind !== 'by_customer' && cancelKind !== 'auto_cancelled' && (
          <View style={styles.row}>
            {/* A suspended customer can't book anyone, so the way on is off (9g). */}
            <ActionButton label={t('quote.actions.tryAnother')} look="primary" enabled={cancelKind !== 'customer_banned'} onPress={() => router.navigate('/providers')} />
          </View>
        )}
        {(state === 'declined' || state === 'noResponse') && (
          <View style={styles.row}>
            <ActionButton label={t('quote.actions.tryAnother')} look="primary" onPress={() => router.navigate('/providers')} />
          </View>
        )}
      </View>
      <CancelSheet
        open={sheet === 'withdraw'}
        onClose={() => setSheet(null)}
        busy={cancel.isPending}
        providerName={providerName}
        onConfirm={cancelWith}
        words={{ title: t('quote.withdraw.title'), body: t('quote.withdraw.body', { provider: providerName }), confirm: t('quote.withdraw.confirm'), keep: t('quote.withdraw.keep') }}
      />
      <CancelSheet
        open={sheet === 'decline'}
        onClose={() => setSheet(null)}
        busy={cancel.isPending}
        providerName={providerName}
        onConfirm={cancelWith}
        words={{ title: t('quote.decline.title'), body: t('quote.decline.body', { provider: providerName }), confirm: t('quote.decline.confirm'), keep: t('quote.decline.keep') }}
      />
      <CancelSheet
        open={sheet === 'cancelDeposit'}
        onClose={() => setSheet(null)}
        busy={cancel.isPending}
        providerName={providerName}
        onConfirm={cancelWith}
        words={{ title: t('quote.depositCancel.title'), body: t('quote.depositCancel.body'), confirm: t('quote.depositCancel.confirm'), keep: t('quote.depositCancel.keep') }}
      />
      {quote && b.deposit && (
        <InfoSheet
          open={sheet === 'cancelOrChange'}
          onClose={() => setSheet(null)}
          title={t('quote.cancelOrChange.title')}
          body={t('quote.cancelOrChange.body', { provider: providerName, terms: quote.terms.body, amount: formatRupiah(b.deposit.amount) })}
          main={{
            label: t('quote.cancelOrChange.chat'),
            onPress: () => {
              setSheet(null);
              chat.start(b.provider.orgId);
            },
          }}
          other={{ label: t('quote.cancelOrChange.close') }}
        />
      )}
      {acceptFor && (
        <AcceptSheet
          key={acceptOpened}
          open={sheet === 'accept'}
          onClose={closeAccept}
          busy={accept.isPending}
          providerName={providerName}
          deposit={acceptFor.deposit === null ? null : formatRupiah(acceptFor.deposit)}
          terms={acceptFor.terms}
          problem={acceptProblem}
          onAccept={acceptQuote}
          onChat={() => {
            setSheet(null);
            chat.start(b.provider.orgId);
          }}
          onViewLatest={closeAccept}
        />
      )}
      {quote && (
        <ChangesSheet
          open={sheet === 'changes'}
          onClose={() => setSheet(null)}
          busy={message.isPending}
          body={t('quote.changes.body', { provider: providerName, when: when(quote.expiresAt) })}
          text={changes}
          onChangeText={(text) => {
            setChanges(text);
            setChangesProblem(null);
          }}
          problem={changesProblem}
          onSend={sendChanges}
        />
      )}
    </View>
  );
}

/** What the later banners need besides the booking: the payments, the invoice and how to write days. */
interface BannerMore {
  providerName: string;
  firstDay: string;
  day: (iso: string) => string;
  locale: Locale;
  zone: string;
  depositPayment: PaymentView | null;
  depositRejected: boolean;
  pay: FinishedPayment | null;
  invoice: InvoiceView | null;
  amountDue: number;
  completedAt: string | null;
  refund: RefundView | null;
}

/** The coloured box under the top bar: what is happening now (C06 status banner). */
function QuoteBanner({ state, booking: b, when, more }: { state: QuoteState; booking: CustomerBookingDetail; when: (iso: string) => string; more: BannerMore }) {
  const { t } = useTranslation('customer');
  const copy = 'quote.banner';
  const quote = b.quote;
  const info = { ...colors.infoNote, border: colors.infoNote.bg };
  const action = { fg: colors.tone.action.text, bg: colors.tone.action.bg, border: colors.tone.action.fill };
  const problem = { fg: colors.tone.problem.text, bg: colors.tone.problem.bg, border: colors.tone.problem.fill };
  const done = { fg: colors.tone.done.text, bg: colors.tone.done.bg, border: colors.tone.done.fill };
  const reasonOf = (p: PaymentView | null) => t(`quote.rejectReasons.${p?.rejection?.reason ?? 'other'}`);
  const proof = (p: PaymentView | null) => ({ title: t(`${copy}.proofTitle`), body: t(`${copy}.proofBody`, { method: p?.method ?? 'bank_transfer' }) });
  let looks: { fg: string; bg: string; border: string };
  let title: string;
  let body: string;
  switch (state) {
    case 'requested':
      looks = { ...colors.bookingStatus.quote_requested, border: colors.amber.border };
      title = t(`${copy}.requestedTitle`);
      body = t(`${copy}.requestedBody`, { when: when(quoteDeadline(new Date(b.startsAt)).toISOString()) });
      break;
    case 'received': {
      looks = info;
      const until = when(quote?.expiresAt ?? b.startsAt);
      const revised = (quote?.revision ?? 1) > 1;
      title = revised ? t(`${copy}.revisedTitle`) : t(`${copy}.receivedTitle`);
      body = revised
        ? t(`${copy}.revisedBody`, { revision: quote?.revision ?? 1, when: until })
        : quote?.deposit
          ? t(`${copy}.receivedBody`, { when: until })
          : t(`${copy}.receivedNoDeposit`, { when: until });
      break;
    }
    case 'deposit': {
      const due = b.deposit?.dueBy ?? null;
      if (more.depositRejected) {
        looks = problem;
        title = t(`${copy}.depositRejectedTitle`);
        body = due ? t(`${copy}.depositRejectedBody`, { reason: reasonOf(more.depositPayment), when: when(due) }) : t(`${copy}.depositRejectedNoTime`, { reason: reasonOf(more.depositPayment) });
      } else {
        looks = action;
        title = t(`${copy}.depositDueTitle`, { when: due ? when(due) : '' });
        body = t(`${copy}.depositDueBody`, { amount: formatRupiah(b.deposit?.amount ?? 0), provider: more.providerName });
      }
      break;
    }
    case 'depositReview':
      looks = info;
      ({ title, body } = proof(more.depositPayment));
      break;
    case 'booked':
      looks = done;
      title = b.deposit?.paidAt ? t(`${copy}.bookedDepositTitle`) : t(`${copy}.bookedTitle`);
      body = t(`${copy}.bookedBody`, { date: more.firstDay });
      break;
    case 'onProgress': {
      looks = { ...colors.bookingStatus.on_progress, border: colors.bookingStatus.on_progress.bg };
      const started = b.timeline.find((s) => s.status === 'on_progress')?.at ?? null;
      title = t(`${copy}.onProgressTitle`);
      body = started ? t(`${copy}.onProgressBody`, { date: more.day(started), time: formatTime(started, more.locale, more.zone) }) : '';
      break;
    }
    case 'finished': {
      const pay = more.pay;
      if (!pay || pay.kind === 'waitingInvoice') {
        looks = info;
        title = t(`${copy}.finishedWaitingTitle`);
        body = t(`${copy}.finishedWaitingBody`, { provider: more.providerName });
      } else if (pay.kind === 'due') {
        looks = action;
        title = t(`${copy}.balanceDueTitle`);
        body = t(`${copy}.balanceDueBody`, { amount: formatRupiah(more.amountDue) });
      } else if (pay.kind === 'rejected') {
        looks = problem;
        title = t(`${copy}.balanceRejectedTitle`);
        body = t(`${copy}.balanceRejectedBody`, { reason: reasonOf(pay.payment), amount: formatRupiah(more.amountDue) });
      } else {
        looks = info;
        ({ title, body } = proof(pay.payment));
      }
      break;
    }
    case 'completed':
      looks = done;
      title = t(`${copy}.completedTitle`);
      body =
        more.invoice && more.invoice.balance === 0
          ? t(`${copy}.completedNothing`, { amount: formatRupiah(more.invoice.total) })
          : more.completedAt
            ? t(`${copy}.completedBody`, { date: more.day(more.completedAt) })
            : '';
      break;
    case 'cancelled': {
      const r = more.refund;
      const c = b.cancellation;
      const provider = more.providerName;
      looks = problem;
      if (r && r.status === 'refunded') {
        looks = done;
        title = t(`${copy}.refundedTitle`);
        body = t(`${copy}.refundedBody`, { amount: formatRupiah(r.amount), date: r.refundedAt ? more.day(r.refundedAt) : '' });
      } else if (r && r.status === 'none') {
        title = t(`${copy}.noRefundTitle`);
        body = t(`${copy}.noRefundBody`, { amount: formatRupiah(r.deposit) });
      } else if (r) {
        looks = action;
        const date = r.dueBy ? more.day(r.dueBy) : '';
        if (r.askedBy === 'provider') {
          title = t(`${copy}.refundPendingTitle`);
          body = t(`${copy}.refundProviderBody`, { provider, reason: r.reason, amount: formatRupiah(r.amount), date });
        } else if (r.amount < r.deposit) {
          title = t(`${copy}.partialTitle`);
          body = t(`${copy}.partialBody`, { amount: formatRupiah(r.amount), date });
        } else {
          title = t(`${copy}.refundPendingTitle`);
          body = t(`${copy}.refundPendingBody`, { amount: formatRupiah(r.amount), date });
        }
      } else if (c?.kind === 'auto_cancelled') {
        // With a quote sent, an automatic cancel means the deposit never came (9 No response is before it).
        title = t(`${copy}.depositExpiredTitle`);
        body = t(`${copy}.depositExpiredBody`, { when: when(c.at) });
      } else if (c) {
        // The booking detail's words for who cancelled and why.
        const key = `bookingDetail.banner.cancelled.${c.kind}` as const;
        title = t(`${key}.title`, { provider });
        const reason = c.kind === 'by_customer' ? (c.reasonCode ? t(`bookingDetail.cancel.reasons.${c.reasonCode}`) : (c.reason ?? '')) : (c.reason ?? '');
        body =
          (c.kind === 'by_provider' || c.kind === 'by_customer') && !reason
            ? t(`${copy}.cancelledNoReason`)
            : t(`${key}.body`, { provider, reason, reference: b.referenceNo, name: c.by.name ?? '', address: b.address.address, time: when(c.at) });
      } else {
        title = t('bookingDetail.banner.cancelled.by_customer.title');
        body = t(`${copy}.cancelledNoReason`);
      }
      break;
    }
    case 'expired':
      looks = { ...colors.bookingStatus.expired, border: colors.neutral.line };
      title = t(`${copy}.expiredTitle`);
      body = t(`${copy}.expiredBody`, { when: when(quote?.expiresAt ?? b.startsAt) });
      break;
    case 'noResponse':
      looks = problem;
      title = t(`${copy}.noResponseTitle`);
      body = t(`${copy}.noResponseBody`, { when: when(quoteDeadline(new Date(b.startsAt)).toISOString()) });
      break;
    case 'declined':
      looks = problem;
      title = t(`${copy}.declinedTitle`);
      body = b.cancellation?.reason ? t(`${copy}.declinedBody`, { reason: b.cancellation.reason }) : t(`${copy}.declinedNoReason`);
      break;
  }
  return (
    <View testID="status-banner" accessibilityRole="summary" style={[styles.banner, { backgroundColor: looks.bg, borderColor: looks.border }]}>
      <Text variant="label" weight="bold" style={{ color: looks.fg }}>
        {title}
      </Text>
      {body ? (
        <Text variant="caption" style={{ color: looks.fg }}>
          {body}
        </Text>
      ) : null}
    </View>
  );
}

/** "Your request": the reference, By quote, the project, the days, where, the category's answers, the budget and the notes. */
function YourRequest({ booking: b, locale, onEdit }: { booking: CustomerBookingDetail; locale: Locale; onEdit?: () => void }) {
  const { t } = useTranslation('customer');
  const brief = b.brief;
  const copy = 'quote.yourRequest';
  return (
    <View testID="your-request" style={styles.card}>
      <View style={styles.cardHead}>
        <Text variant="bodyLg" weight="bold" style={styles.grow}>
          {t(`${copy}.title`)}
        </Text>
        {onEdit && (
          <Pressable accessibilityRole="button" accessibilityLabel={t(`${copy}.edit`)} onPress={onEdit} hitSlop={spacing[2]}>
            <Text variant="body" weight="bold" tone="brand">
              {t(`${copy}.edit`)}
            </Text>
          </Pressable>
        )}
      </View>
      <Row label={t(`${copy}.bookingId`)} value={b.referenceNo} />
      <Row label={t(`${copy}.type`)} value={t(`${copy}.byQuote`)} />
      <Row label={t(`${copy}.project`)} value={brief?.projectName ?? b.service.title} />
      {brief && <Row label={t(`${copy}.dates`)} value={quoteDates(brief.startDate, brief.days, locale)} />}
      <Row label={t(`${copy}.location`)} value={b.address.address} />
      {brief?.questions.map((q) =>
        brief.answers[q.key] === undefined ? null : <Row key={q.key} label={localized(q.label, locale)} value={String(brief.answers[q.key])} />,
      )}
      {brief?.budget && (
        <Row
          label={t(`${copy}.budget`)}
          value={budgetText(brief.budget, { from: (amount) => t(`${copy}.budgetFrom`, { amount }), upTo: (amount) => t(`${copy}.budgetUpTo`, { amount }) })}
        />
      )}
      {b.notes ? <Row label={t(`${copy}.notes`)} value={b.notes} /> : null}
      {brief && brief.fileIds.length > 0 && <Row label={t(`${copy}.files`)} value={t(`${copy}.fileCount`, { count: brief.fileIds.length })} />}
    </View>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.rowLine}>
      <Text tone="muted">{label}</Text>
      <Text style={styles.value}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.neutral.bg },
  problem: { gap: spacing[3], padding: spacing[4] },
  scroll: { padding: spacing[4], gap: spacing[3] },
  banner: { borderRadius: radius.card, padding: spacing[4], gap: spacing[1], borderWidth: 1 },
  card: { backgroundColor: colors.neutral.white, borderRadius: radius.card, borderWidth: 1, borderColor: colors.neutral.line, padding: spacing[4], gap: spacing[3] },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: spacing[3] },
  grow: { flex: 1 },
  rowLine: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing[4] },
  value: { flex: 1, textAlign: 'right' },
  footer: { paddingHorizontal: spacing[4], paddingTop: spacing[3], gap: spacing[2], backgroundColor: colors.neutral.white, borderTopWidth: 1, borderTopColor: colors.neutral.line },
  row: { flexDirection: 'row', gap: spacing[3] },
});
