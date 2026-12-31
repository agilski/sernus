import type { SavedAddress } from '@sernus/contracts';
import { useAuth } from '@sernus/mobile-core';
import { Button, Text } from '@sernus/mobile-ui';
import { colors, radius, spacing } from '@sernus/ui-tokens';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';

import { BottomSheet } from './bottom-sheet';
import { LineIcon } from '@/components/line-icon';
import { usePickedAddress } from '@/hooks/use-providers';

/**
 * The header's location button (product.md → Location button): the picked address's label, opening
 * Choose location (C01). Guests and customers with no address read "Add address": guests go to log
 * in (owner decided 2026-12-26), customers to Add address.
 */
export function LocationChip() {
  const { t } = useTranslation('customer');
  const router = useRouter();
  const { status } = useAuth();
  const { address, addresses, pick } = usePickedAddress();
  const [open, setOpen] = useState(false);

  const press = () => (status === 'signedIn' ? setOpen(true) : router.push('/log-in'));
  const label = address?.label ?? t('providers.location.add');

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={address ? t('providers.location.choose', { label }) : label}
        onPress={press}
        hitSlop={spacing[2]}
        style={styles.chip}
      >
        <LineIcon name="pin" size={14} color={colors.brand.primary} />
        <Text variant="caption" weight="semibold" numberOfLines={1} style={styles.label}>
          {label}
        </Text>
        <LineIcon name="chevronDown" size={12} color={colors.neutral.muted} strokeWidth={2.4} />
      </Pressable>
      {status === 'signedIn' && (
        <LocationSheet
          open={open}
          onClose={() => setOpen(false)}
          addresses={addresses}
          pickedId={address?.id ?? null}
          onPick={async (id) => {
            await pick(id);
            setOpen(false);
          }}
          onAdd={() => {
            setOpen(false);
            router.push('/add-address');
          }}
        />
      )}
    </>
  );
}

export interface LocationSheetProps {
  open: boolean;
  onClose: () => void;
  addresses: SavedAddress[];
  pickedId: string | null;
  onPick: (id: string) => void;
  onAdd: () => void;
}

/** C01 Choose location: the saved addresses (default first), Add new address; or the empty state. */
export function LocationSheet({ open, onClose, addresses, pickedId, onPick, onAdd }: LocationSheetProps) {
  const { t } = useTranslation('customer');
  return (
    <BottomSheet isPresented={open} onDismiss={onClose} containerColor={colors.neutral.white}>
      <View style={styles.sheet}>
        <Text variant="h3" weight="bold" accessibilityRole="header">
          {t('providers.location.title')}
        </Text>
        <Text variant="label" tone="muted">
          {t('providers.location.body')}
        </Text>
        {addresses.length === 0 ? (
          <>
            <View style={styles.empty}>
              <View style={styles.emptyIcon}>
                <LineIcon name="pin" size={22} color={colors.brand.primary} />
              </View>
              <Text variant="button" weight="bold">
                {t('providers.location.emptyTitle')}
              </Text>
              <Text variant="caption" tone="muted">
                {t('providers.location.emptyBody')}
              </Text>
              <View style={styles.emptyButton}>
                <Button label={t('providers.location.emptyAdd')} size="md" onPress={onAdd} />
              </View>
            </View>
            <Text variant="caption" tone="muted">
              {t('providers.location.emptyNote')}
            </Text>
          </>
        ) : (
          <View style={styles.list}>
            {addresses.map((a) => {
              const picked = a.id === pickedId;
              return (
                <Pressable key={a.id} accessibilityRole="radio" accessibilityState={{ checked: picked }} accessibilityLabel={`${a.label}, ${a.address}`} onPress={() => onPick(a.id)} style={styles.row}>
                  <View style={styles.rowIcon}>
                    <LineIcon name="pin" size={18} color={colors.brand.primary} />
                  </View>
                  <View style={styles.rowText}>
                    <View style={styles.rowTitle}>
                      <Text variant="button" weight={picked ? 'bold' : 'semibold'}>
                        {a.label}
                      </Text>
                      {a.isDefault && (
                        <View style={styles.tag}>
                          <Text variant="micro" weight="bold" tone="brand">
                            {t('providers.location.default')}
                          </Text>
                        </View>
                      )}
                    </View>
                    <Text variant="caption" tone="muted" numberOfLines={1}>
                      {a.address}
                    </Text>
                  </View>
                </Pressable>
              );
            })}
            <Pressable accessibilityRole="button" onPress={onAdd} style={styles.row}>
              <View style={[styles.rowIcon, styles.addIcon]}>
                <LineIcon name="plus" size={18} color={colors.brand.primary} />
              </View>
              <Text variant="button" weight="bold" tone="brand">
                {t('providers.location.addNew')}
              </Text>
            </Pressable>
          </View>
        )}
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing[1],
    // Grows with larger text and gives way first in a tight header, so the buttons beside it stay whole.
    minHeight: 28,
    maxWidth: 160,
    flexShrink: 1,
    paddingHorizontal: spacing[3],
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.neutral.line,
    backgroundColor: colors.neutral.white,
  },
  label: { flexShrink: 1 },
  sheet: { paddingHorizontal: spacing[4], paddingTop: spacing[4], paddingBottom: spacing[6], gap: spacing[1] },
  list: { marginTop: spacing[4] },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing[3], minHeight: 60, borderBottomWidth: 1, borderBottomColor: colors.neutral.line },
  rowIcon: { width: 36, height: 36, borderRadius: radius.full, backgroundColor: colors.brand.primaryLight, alignItems: 'center', justifyContent: 'center' },
  addIcon: { backgroundColor: colors.neutral.white, borderWidth: 1, borderColor: colors.brand.primary },
  rowText: { flex: 1, gap: 2 },
  rowTitle: { flexDirection: 'row', alignItems: 'center', gap: spacing[2] },
  tag: { backgroundColor: colors.brand.primaryLight, borderRadius: radius.full, paddingHorizontal: spacing[2], paddingVertical: 1 },
  empty: {
    marginTop: spacing[4],
    marginBottom: spacing[4],
    padding: spacing[4],
    alignItems: 'center',
    gap: spacing[1],
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.neutral.line,
    backgroundColor: colors.neutral.bg,
  },
  emptyIcon: { width: 44, height: 44, borderRadius: radius.full, backgroundColor: colors.brand.primaryLight, alignItems: 'center', justifyContent: 'center' },
  emptyButton: { marginTop: spacing[2] },
});
