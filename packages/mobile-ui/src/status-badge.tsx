import type { BookingStatus } from '@sernus/contracts';
import { colors, radius, spacing } from '@sernus/ui-tokens';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { Text } from './text.js';

/**
 * A booking's status pill (Figma: Booking / Status Badge): the status name in its own colours.
 * The name comes from `bookingStatus.<status>` in the app's namespace, falling back to `common`, so
 * the customer app shows "Payment due" for `finished`.
 */
export function StatusBadge({ status }: { status: BookingStatus }) {
  const { t } = useTranslation();
  const { fg, bg } = colors.bookingStatus[status];
  const name = t(`bookingStatus.${status}`);
  return (
    <View testID="status-badge" accessible accessibilityLabel={t('statusLabel', { status: name })} style={[styles.badge, { backgroundColor: bg }]}>
      <Text variant="caption" weight="bold" style={{ color: fg }}>
        {name}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  // Figma chip: 24 tall (caption line 16 + 4 + 4), 12 either side, fully round.
  badge: { alignSelf: 'flex-start', paddingHorizontal: spacing[3], paddingVertical: spacing[1], borderRadius: radius.full },
});
