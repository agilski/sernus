import type { CustomerBookingDetail, CustomerCancelReason, DoerTitle, RescheduleBookingRequest } from '@sernus/contracts';
import { formatTime, type Locale } from '@sernus/i18n';
import { Text } from '@sernus/mobile-ui';
import { colors, spacing } from '@sernus/ui-tokens';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { Sheet } from '@/components/sheet';
import { useBookingAvailability } from '@/hooks/use-booking';
import { DateTimeSection } from '@/screens/book/date-time-section';
import { dateOn, fullDate } from '@/utils/booking-dates';
import { dayOpenFor } from '@/utils/booking-form';

const HOUR_MS = 3_600_000;
const REASONS = ['changed_plans', 'found_another_provider', 'wrong_details', 'other'] as const satisfies readonly CustomerCancelReason[];

interface SheetBase {
  open: boolean;
  onClose: () => void;
  busy: boolean;
}

/** "Cancel this booking?": one of four reasons, then Cancel booking (red) or Keep booking. */
export function CancelSheet({
  open,
  onClose,
  busy,
  providerName,
  onConfirm,
  words,
}: SheetBase & { providerName: string; onConfirm: (reason: CustomerCancelReason) => void; words?: { title: string; body: string; confirm: string; keep: string } }) {
  const { t } = useTranslation('customer');
  const [reason, setReason] = useState<CustomerCancelReason | null>(null);
  // A quote request's Withdraw uses the same four reasons in its own words (C06 1 Withdraw request).
  const w = words ?? { title: t('bookingDetail.cancel.title'), body: t('bookingDetail.cancel.body', { provider: providerName }), confirm: t('bookingDetail.cancel.confirm'), keep: t('bookingDetail.cancel.keep') };
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={w.title}
      body={w.body}
      main={{ label: w.confirm, variant: 'danger', loading: busy, disabled: !reason, onPress: () => reason && onConfirm(reason) }}
      other={{ label: w.keep }}
    >
      <View accessibilityRole="radiogroup" style={styles.reasons}>
        {REASONS.map((r) => {
          const on = r === reason;
          return (
            <Pressable key={r} accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={() => setReason(r)} style={styles.reason}>
              <View style={[styles.radio, on && styles.radioOn]}>{on && <View style={styles.radioDot} />}</View>
              <Text>{t(`bookingDetail.cancel.reasons.${r}`)}</Text>
            </Pressable>
          );
        })}
      </View>
    </Sheet>
  );
}

/** "Technician didn't come?": cancels at no charge and reports it to Sernus (8.3). */
export function LateSheet({ open, onClose, busy, booking, doer, providerName, onConfirm }: SheetBase & { booking: CustomerBookingDetail; doer: DoerTitle; providerName: string; onConfirm: () => void }) {
  const { t } = useTranslation('customer');
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t('bookingDetail.late.title', { doer: t(`bookingDetail.doerTitle.${doer}`) })}
      body={t('bookingDetail.late.body', { reference: booking.referenceNo })}
      main={{ label: t('bookingDetail.late.confirm'), variant: 'danger', loading: busy, onPress: onConfirm }}
      other={{ label: t('bookingDetail.late.keep') }}
    >
      <Text variant="label" tone="muted">
        {t('bookingDetail.late.hint', { name: booking.operator?.name ?? t(`bookingDetail.yourDoer.${doer}`), provider: providerName })}
      </Text>
    </Sheet>
  );
}

export interface RescheduleSheetProps extends SheetBase {
  booking: CustomerBookingDetail;
  providerId: string;
  providerName: string;
  locale: Locale;
  zone: string;
  onConfirm: (body: Omit<RescheduleBookingRequest, 'version'>) => void;
}

/** C03 Reschedule: the current appointment, the provider's free days and starts, and what happens next. */
export function RescheduleSheet({ open, onClose, busy, booking: b, providerId, providerName, locale, zone, onConfirm }: RescheduleSheetProps) {
  const { t } = useTranslation('customer');
  const hours = b.allDay ? null : Math.max(1, Math.round((Date.parse(b.endsAt) - Date.parse(b.startsAt)) / HOUR_MS));
  const availability = useBookingAvailability(providerId, hours, { enabled: open });
  const days = availability.data?.days ?? [];
  const [chosenDate, setDate] = useState<string | null>(null);
  const [chosenStart, setStart] = useState<string | null>(null);
  const date = chosenDate ?? days.find(dayOpenFor)?.date ?? null;
  const day = days.find((d) => d.date === date);
  const start = chosenStart && day?.slots.some((s) => s.start === chosenStart) ? chosenStart : null;
  const ready = hours === null ? !!day && dayOpenFor(day) : !!start;

  const confirm = () => {
    if (hours === null && date) onConfirm({ date });
    else if (start) onConfirm({ start });
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={t('bookingDetail.reschedule.title')}
      main={{ label: t('bookingDetail.reschedule.submit'), loading: busy, disabled: !ready, onPress: confirm }}
      other={{ label: t('bookingDetail.cancel.keep') }}
    >
      <View style={styles.current}>
        <Text variant="caption" weight="semibold" tone="muted">
          {t('bookingDetail.reschedule.current')}
        </Text>
        <Text variant="button" weight="bold">
          {t('bookingDetail.when', { date: fullDate(dateOn(b.startsAt, zone), locale), time: formatTime(b.startsAt, locale, zone) })}
        </Text>
      </View>
      <DateTimeSection
        heading={t('bookingDetail.reschedule.heading')}
        days={days}
        locale={locale}
        loading={availability.isPending && open}
        failed={availability.isError}
        onRetry={() => void availability.refetch()}
        hours={hours}
        date={date}
        onDate={(d) => {
          setDate(d);
          setStart(null);
        }}
        start={start}
        onStart={setStart}
        taken={false}
      />
      <View style={styles.notes}>
        {(['confirmNote', 'staysNote', 'closeNote'] as const).map((k) => (
          <Text key={k} variant="caption" tone="muted">
            {t(`bookingDetail.reschedule.${k}`, { provider: providerName })}
          </Text>
        ))}
      </View>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  reasons: { gap: spacing[1] },
  reason: { flexDirection: 'row', alignItems: 'center', gap: spacing[3], minHeight: 44 },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: colors.neutral.line, alignItems: 'center', justifyContent: 'center' },
  radioOn: { borderColor: colors.brand.primary },
  radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.brand.primary },
  current: { gap: 2 },
  notes: { gap: spacing[1] },
});
