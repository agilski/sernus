import type { SavedAddress } from '@sernus/contracts';
import { Button, Text } from '@sernus/mobile-ui';
import { colors, radius, spacing } from '@sernus/ui-tokens';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { LineIcon } from '@/components/line-icon';

import { SectionTitle } from './section-title';

export interface AddressSectionProps {
  address: SavedAddress | null;
  /** The red line under the card (the provider doesn't serve this address). */
  problem: string | null;
  onChange: () => void;
  onAdd: () => void;
}

/**
 * 3. Address: the picked saved address with its note, and Change (owner decided 2027-02-09: a saved
 * address with a pin, not typed fields). With none saved yet, Add an address.
 */
export function AddressSection({ address, problem, onChange, onAdd }: AddressSectionProps) {
  const { t } = useTranslation('customer');
  return (
    <View style={styles.section}>
      <SectionTitle title={t('booking.address.heading')} required />
      {address ? (
        <View style={[styles.card, problem && styles.cardProblem]}>
          <View style={styles.icon}>
            <LineIcon name="pin" size={18} color={colors.brand.primary} />
          </View>
          <View style={styles.text}>
            <Text variant="button" weight="bold">
              {address.label}
            </Text>
            <Text variant="label">{address.address}</Text>
            {address.note && (
              <Text variant="caption" tone="muted">
                {address.note}
              </Text>
            )}
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel={t('booking.address.changeLabel', { label: address.label })} onPress={onChange} hitSlop={spacing[2]}>
            <Text variant="body" weight="bold" tone="brand">
              {t('booking.address.change')}
            </Text>
          </Pressable>
        </View>
      ) : (
        <View style={styles.empty}>
          <Text variant="label" tone="muted">
            {t('booking.address.empty')}
          </Text>
          <Button variant="secondary" size="md" label={t('booking.address.add')} onPress={onAdd} />
        </View>
      )}
      {problem && (
        <Text variant="caption" weight="semibold" style={styles.problem}>
          {problem}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { padding: spacing[4], gap: spacing[2] },
  card: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing[3], padding: spacing[3], borderRadius: radius.card, borderWidth: 1, borderColor: colors.neutral.line, backgroundColor: colors.neutral.white },
  cardProblem: { borderColor: colors.tone.problem.text },
  icon: { width: 36, height: 36, borderRadius: radius.full, backgroundColor: colors.brand.primaryLight, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, gap: 2 },
  empty: { gap: spacing[2] },
  problem: { color: colors.tone.problem.text },
});
