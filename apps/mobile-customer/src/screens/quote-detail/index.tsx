import { quoteDeadline, localized, type CustomerBookingDetail } from '@sernus/contracts';
import { formatDateTime, isLocale, type Locale } from '@sernus/i18n';
import { Button, FormBanner, StatusBadge, Text, TopBar, useShowSkeleton } from '@sernus/mobile-ui';
import { colors, radius, spacing } from '@sernus/ui-tokens';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ActionButton } from '@/components/action-button';
import { useBooking, useCancelBooking } from '@/hooks/use-booking';
import { useCategories, useProviderProfile } from '@/hooks/use-providers';
import { useStartChat } from '@/hooks/use-start-chat';
import { deviceTimeZone } from '@/utils/clock';
import { problemOf } from '@/utils/problem';
import { budgetText, quoteDates } from '@/utils/quote-form';

import { DetailSkeleton } from '../booking-detail/detail-skeleton';
import { ProgressCard } from '../booking-detail/progress-card';
import { CancelSheet } from '../booking-detail/sheets';

/**
 * C06 Quote Detail. Built so far (roadmap 15.9, part 1): 1 Requested — until when the provider can
 * quote, "Step 1 of 7", Your request with Edit, Chat with {provider} and Withdraw request.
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
  const chat = useStartChat();
  const [withdrawing, setWithdrawing] = useState(false);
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
  const requested = b.status === 'quote_requested';
  const withdraw = (reason: Parameters<typeof cancel.mutate>[0]['reason']) =>
    cancel.mutate(
      { version: b.version, reason },
      {
        onSuccess: () => {
          setWithdrawing(false);
          back();
        },
        onError: (error) => {
          setWithdrawing(false);
          const code = problemOf(error)?.code ?? 'FAILED';
          setBanner(code === 'OFFLINE' ? tc('auth.offline') : code === 'FAILED' ? tc('auth.failed') : t('bookingDetail.errors.changed'));
        },
      },
    );

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <TopBar backLabel={tc('auth.back')} onBack={back} title={b.referenceNo} trailing={<StatusBadge status={b.status} />} />
      <ScrollView contentContainerStyle={styles.scroll}>
        {banner && <FormBanner tone="problem" message={banner} />}
        {chat.failed && <FormBanner tone="problem" message={t('chat.thread.errors.openFailed')} />}
        {requested && (
          <View testID="status-banner" accessibilityRole="summary" style={[styles.banner, { backgroundColor: colors.bookingStatus.quote_requested.bg }]}>
            <Text variant="label" weight="bold" style={{ color: colors.bookingStatus.quote_requested.fg }}>
              {t('quote.banner.requestedTitle')}
            </Text>
            <Text variant="caption" style={{ color: colors.bookingStatus.quote_requested.fg }}>
              {t('quote.banner.requestedBody', { when: formatDateTime(quoteDeadline(new Date(b.startsAt)).toISOString(), locale, zone) })}
            </Text>
          </View>
        )}
        <ProgressCard booking={b} providerName={providerName} serviceLabel={b.service.title} doer={doer} locale={locale} zone={zone} />
        <YourRequest booking={b} locale={locale} onEdit={requested ? () => router.push({ pathname: '/edit-request/[id]', params: { id: b.id } }) : undefined} />
      </ScrollView>
      <View testID="quote-actions" style={[styles.footer, { paddingBottom: insets.bottom + spacing[3] }]}>
        <View style={styles.row}>
          <ActionButton label={t('bookingDetail.actions.chatProvider', { provider: providerName })} look="secondary" onPress={() => chat.start(b.provider.orgId)} />
        </View>
        {requested && (
          <View style={styles.row}>
            <ActionButton label={t('quote.withdraw.action')} look="secondaryDanger" onPress={() => setWithdrawing(true)} />
          </View>
        )}
      </View>
      <CancelSheet
        open={withdrawing}
        onClose={() => setWithdrawing(false)}
        busy={cancel.isPending}
        providerName={providerName}
        onConfirm={withdraw}
        words={{ title: t('quote.withdraw.title'), body: t('quote.withdraw.body', { provider: providerName }), confirm: t('quote.withdraw.confirm'), keep: t('quote.withdraw.keep') }}
      />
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
  banner: { borderRadius: radius.card, padding: spacing[4], gap: spacing[1], borderWidth: 1, borderColor: colors.amber.border },
  card: { backgroundColor: colors.neutral.white, borderRadius: radius.card, borderWidth: 1, borderColor: colors.neutral.line, padding: spacing[4], gap: spacing[3] },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: spacing[3] },
  grow: { flex: 1 },
  rowLine: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing[4] },
  value: { flex: 1, textAlign: 'right' },
  footer: { paddingHorizontal: spacing[4], paddingTop: spacing[3], gap: spacing[2], backgroundColor: colors.neutral.white, borderTopWidth: 1, borderTopColor: colors.neutral.line },
  row: { flexDirection: 'row', gap: spacing[3] },
});
