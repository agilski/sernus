import { Text } from '@sernus/mobile-ui';
import { colors, radius, spacing } from '@sernus/ui-tokens';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

/** A form section's numbered title: a red star when required, or the grey Optional tag. */
export function SectionTitle({ title, required = false }: { title: string; required?: boolean }) {
  const { t } = useTranslation('customer');
  return (
    <View style={styles.row}>
      <Text variant="title" weight="bold" accessibilityRole="header">
        {title}
        {required && <Text variant="title" weight="bold" style={styles.star}>{' *'}</Text>}
      </Text>
      {!required && (
        <View style={styles.tag}>
          <Text variant="caption" weight="semibold" tone="muted">
            {t('booking.notes.optional')}
          </Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 24 },
  star: { color: colors.action.delete },
  tag: { paddingHorizontal: spacing[3], height: 24, justifyContent: 'center', borderRadius: radius.full, borderWidth: 1, borderColor: colors.neutral.line, backgroundColor: colors.neutral.bg },
});
