import type { PublicListing } from '@sernus/contracts';
import { Text } from '@sernus/mobile-ui';
import { colors, formatRupiah, radius, spacing } from '@sernus/ui-tokens';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { LineIcon } from '@/components/line-icon';

export interface ServicesCardProps {
  services: PublicListing[];
  /** A service row and "Request a custom quote" open the booking or quote form (coming soon for now). */
  onOpenService: (service: PublicListing) => void;
  onCustomQuote: () => void;
}

/** C02 Services: a plain list (name, type line, price, chevron), ending with "Need something not listed?". */
export function ServicesCard({ services, onOpenService, onCustomQuote }: ServicesCardProps) {
  const { t } = useTranslation('customer');
  const copy = 'providerProfile';

  const typeLine = (s: PublicListing) => {
    if (s.serviceType === 'quote') return t(`${copy}.quoteLine`, { days: s.minimumNoticeDays });
    return t(`${copy}.standardLine`, { duration: s.duration.kind === 'hours' ? t(`${copy}.hours`, { count: s.duration.hours }) : t(`${copy}.fullDay`) });
  };

  return (
    <View style={styles.card}>
      <Text variant="bodyLg" weight="bold" accessibilityRole="header">
        {t(`${copy}.services`)}
      </Text>
      {services.map((s) => (
        <Pressable key={s.id} accessibilityRole="button" onPress={() => onOpenService(s)} style={styles.row}>
          <View style={styles.rowText}>
            <Text variant="button" weight="bold">
              {s.title}
            </Text>
            <Text variant="caption" tone="muted">
              {typeLine(s)}
            </Text>
          </View>
          {s.serviceType === 'standard' ? (
            <Text variant="button" weight="bold">
              {formatRupiah(s.price)}
            </Text>
          ) : s.priceFrom !== null ? (
            <View style={styles.price}>
              <Text variant="micro" weight="medium" tone="muted">
                {t(`${copy}.from`)}
              </Text>
              <Text variant="button" weight="bold">
                {formatRupiah(s.priceFrom)}
              </Text>
            </View>
          ) : (
            <Text variant="button" weight="bold">
              {t(`${copy}.custom`)}
            </Text>
          )}
          <LineIcon name="chevronRight" size={16} color={colors.neutral.muted} />
        </Pressable>
      ))}
      <Pressable accessibilityRole="button" onPress={onCustomQuote} style={[styles.row, styles.custom]}>
        <View style={styles.rowText}>
          <Text variant="button" weight="bold">
            {t(`${copy}.customQuoteTitle`)}
          </Text>
          <Text variant="caption" weight="semibold" tone="brand">
            {t(`${copy}.customQuoteLink`)}
          </Text>
        </View>
        <LineIcon name="chevronRight" size={16} color={colors.brand.primary} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.neutral.white, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.neutral.line, padding: spacing[4], gap: spacing[3] },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[2],
    minHeight: 62,
    paddingHorizontal: spacing[3],
    borderRadius: radius.control,
    borderWidth: 1,
    borderColor: colors.neutral.line,
  },
  rowText: { flex: 1, gap: 2 },
  price: { alignItems: 'flex-end' },
  custom: { borderColor: colors.brand.primary },
});
