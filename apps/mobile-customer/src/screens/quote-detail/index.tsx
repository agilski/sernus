import { quoteDeadline, localized, type CustomerBookingDetail, type CustomerCancelReason } from '@sernus/contracts';
import { formatDate, formatDateTime, isLocale, type Locale } from '@sernus/i18n';
import { Button, FormBanner, StatusBadge, Text, TopBar, useShowSkeleton } from '@sernus/mobile-ui';
import { colors, formatRupiah, radius, spacing } from '@sernus/ui-tokens';
import * as Crypto from 'expo-crypto';
import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ActionButton } from '@/components/action-button';
import { useAcceptQuote, useBooking, useCancelBooking } from '@/hooks/use-booking';
import { useMessageProvider } from '@/hooks/use-chats';
import { useCategories, useProviderProfile } from '@/hooks/use-providers';
import { useStartChat } from '@/hooks/use-start-chat';
import { deviceTimeZone } from '@/utils/clock';
import { problemOf } from '@/utils/problem';
import { quoteStateOf, type QuoteState } from '@/utils/quote-detail';
import { budgetText, quoteDates } from '@/utils/quote-form';

import { DetailSkeleton } from '../booking-detail/detail-skeleton';
import { ProgressCard } from '../booking-detail/progress-card';
import { CancelSheet } from '../booking-detail/sheets';
import { DepositCard, QuoteCard, TermsCard } from './quote-cards';
import { AcceptSheet, ChangesSheet, type AcceptProblem, type ChangesProblem } from './quote-sheets';

type Sheet = 'withdraw' | 'decline' | 'accept' | 'changes' | null;
interface AcceptSnapshot {
  version: number;
  revision: number;
  deposit: number | null;
  terms: string;
}

/**
 * C06 Quote Detail. Built so far (roadmap 15.9, parts 1-2): 1 Requested (Edit, Withdraw request),
 * 2 Quote received (the quote, deposit and terms; Accept with the terms, Request changes as a chat
 * message, Decline), 8 Expired, 9 No response and 9b Declined. Later states show Coming soon.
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
  const failedText = (code: string) => (code === 'OFFLINE' ? tc('auth.offline') : code === 'FAILED' ? tc('auth.failed') : t('bookingDetail.errors.changed'));

  if (state === 'later') {
    // Deposit onward, and the other cancellations, come with parts 3-4 of 15.9.
    return (
      <View style={[styles.screen, { paddingTop: insets.top }]}>
        <TopBar backLabel={tc('auth.back')} onBack={back} title={b.referenceNo} trailing={<StatusBadge status={b.status} />} />
        <Text tone="muted" style={styles.soon}>
          {t('comingSoon.body')}
        </Text>
      </View>
    );
  }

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
        <QuoteBanner state={state} booking={b} when={when} />
        <ProgressCard booking={b} providerName={providerName} serviceLabel={b.service.title} doer={doer} locale={locale} zone={zone} />
        {quote && (state === 'received' || state === 'expired') && (
          <>
            <QuoteCard quote={quote} locale={locale} />
            {state === 'received' && quote.deposit && <DepositCard deposit={quote.deposit} providerName={providerName} />}
            {state === 'received' && <TermsCard body={quote.terms.body} />}
          </>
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

/** The coloured box under the top bar: what is happening now (C06 status banner). */
function QuoteBanner({ state, booking: b, when }: { state: Exclude<QuoteState, 'later'>; booking: CustomerBookingDetail; when: (iso: string) => string }) {
  const { t } = useTranslation('customer');
  const copy = 'quote.banner';
  const quote = b.quote;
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
      looks = { ...colors.infoNote, border: colors.infoNote.bg };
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
    case 'expired':
      looks = { ...colors.bookingStatus.expired, border: colors.neutral.line };
      title = t(`${copy}.expiredTitle`);
      body = t(`${copy}.expiredBody`, { when: when(quote?.expiresAt ?? b.startsAt) });
      break;
    case 'noResponse':
      looks = { fg: colors.tone.problem.text, bg: colors.tone.problem.bg, border: colors.tone.problem.fill };
      title = t(`${copy}.noResponseTitle`);
      body = t(`${copy}.noResponseBody`, { when: when(quoteDeadline(new Date(b.startsAt)).toISOString()) });
      break;
    case 'declined':
      looks = { fg: colors.tone.problem.text, bg: colors.tone.problem.bg, border: colors.tone.problem.fill };
      title = t(`${copy}.declinedTitle`);
      body = b.cancellation?.reason ? t(`${copy}.declinedBody`, { reason: b.cancellation.reason }) : t(`${copy}.declinedNoReason`);
      break;
  }
  return (
    <View testID="status-banner" accessibilityRole="summary" style={[styles.banner, { backgroundColor: looks.bg, borderColor: looks.border }]}>
      <Text variant="label" weight="bold" style={{ color: looks.fg }}>
        {title}
      </Text>
      <Text variant="caption" style={{ color: looks.fg }}>
        {body}
      </Text>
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
  soon: { padding: spacing[4] },
  card: { backgroundColor: colors.neutral.white, borderRadius: radius.card, borderWidth: 1, borderColor: colors.neutral.line, padding: spacing[4], gap: spacing[3] },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: spacing[3] },
  grow: { flex: 1 },
  rowLine: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing[4] },
  value: { flex: 1, textAlign: 'right' },
  footer: { paddingHorizontal: spacing[4], paddingTop: spacing[3], gap: spacing[2], backgroundColor: colors.neutral.white, borderTopWidth: 1, borderTopColor: colors.neutral.line },
  row: { flexDirection: 'row', gap: spacing[3] },
});
