import type { SavedAddress } from '@sernus/contracts';
import { formatTimeRange, type Locale } from '@sernus/i18n';
import { Text } from '@sernus/mobile-ui';
import { colors, formatRupiah, spacing } from '@sernus/ui-tokens';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { BottomSheet } from '@/components/bottom-sheet';
import { LineIcon } from '@/components/line-icon';
import type { PickedService, StandardService } from '@/utils/booking-form';

import { fullDate } from '@/utils/booking-dates';
import { SubmitButton } from './submit-button';

export interface SummarySheetProps {
  open: boolean;
  onClose: () => void;
  locale: Locale;
  timeZone: string;
  date: string;
  /** The visit: start and end (UTC); a full-day visit runs from opening to closing. */
  startsAt: string;
  endsAt: string;
  /** null: a full-day visit. */
  hours: number | null;
  address: SavedAddress;
  lines: PickedService[];
  services: StandardService[];
  total: number;
  onSubmit: () => Promise<boolean>;
  onDone: () => void;
}

/** C03 Booking / Summary sheet: when, where, each service and the total, then Submit Booking. */
export function SummarySheet({ open, onClose, locale, timeZone, date, startsAt, endsAt, hours, address, lines, services, total, onSubmit, onDone }: SummarySheetProps) {
  const { t } = useTranslation('customer');
  const range = formatTimeRange(startsAt, endsAt, locale, timeZone);

  return (
    <BottomSheet isPresented={open} onDismiss={onClose} containerColor={colors.neutral.white}>
      <View style={styles.content}>
        <Text variant="h3" weight="bold" accessibilityRole="header">
          {t('booking.summary.title')}
        </Text>
        <View style={styles.block}>
          <Text variant="button" weight="semibold">
            {fullDate(date, locale)}
          </Text>
          <Text variant="label" tone="muted">
            {hours === null ? t('booking.summary.fullDay', { range }) : t('booking.summary.time', { range, hours })}
          </Text>
        </View>
        <View style={[styles.block, styles.rule]}>
          <Text variant="label">{address.address}</Text>
          {address.note && (
            <Text variant="caption" tone="muted">
              {address.note}
            </Text>
          )}
        </View>
        <View style={[styles.block, styles.rule]}>
          {lines.map((line) => {
            const service = services.find((s) => s.id === line.serviceId);
            if (!service) return null;
            return (
              <View key={line.serviceId} style={styles.line}>
                <View style={styles.lineText}>
                  <Text variant="body" weight="semibold">
                    {service.title}
                  </Text>
                  <Text variant="caption" tone="muted">
                    {service.duration.kind === 'full_day'
                      ? t('booking.summary.lineFullDay', { quantity: line.quantity })
                      : t('booking.summary.line', { quantity: line.quantity, hours: service.duration.hours })}
                  </Text>
                </View>
                <Text variant="body" weight="semibold">
                  {formatRupiah(service.price * line.quantity)}
                </Text>
              </View>
            );
          })}
        </View>
        <View style={[styles.line, styles.rule, styles.totalRow]}>
          <Text variant="button" weight="bold">
            {t('booking.summary.total')}
          </Text>
          <Text variant="title" weight="bold">
            {formatRupiah(total)}
          </Text>
        </View>
        <View style={styles.cancel}>
          <LineIcon name="shield" size={16} color={colors.tone.done.text} />
          <Text variant="caption" tone="muted">
            {t('booking.summary.freeCancel')}
          </Text>
        </View>
        <SubmitButton label={t('booking.summary.submit')} onSubmit={onSubmit} onDone={onDone} />
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing[5], paddingTop: spacing[4], paddingBottom: spacing[6], gap: spacing[3] },
  block: { gap: 2 },
  rule: { borderTopWidth: 1, borderTopColor: colors.neutral.line, paddingTop: spacing[3] },
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing[3], paddingVertical: 2 },
  lineText: { flex: 1, gap: 2 },
  totalRow: { marginTop: 0 },
  cancel: { flexDirection: 'row', alignItems: 'center', gap: spacing[2] },
});
