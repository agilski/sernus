import { MAX_SAVED_ADDRESSES, type SavedAddress } from '@sernus/contracts';
import { Button, FormBanner, Text, TopBar } from '@sernus/mobile-ui';
import { colors, radius, spacing } from '@sernus/ui-tokens';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MenuIcon } from '@/components/menu-icon';
import { useSavedAddresses } from '@/hooks/use-addresses';

/** C08 Saved Addresses: List (default first) with Edit on each card, Empty, and Add address (greyed at 10 with the line why). */
export function AddressesScreen() {
  const { t } = useTranslation('customer');
  const { t: tc } = useTranslation('common');
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const addresses = useSavedAddresses();
  const add = () => router.push('/add-address');
  const full = (addresses.data?.length ?? 0) >= MAX_SAVED_ADDRESSES;

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <TopBar title={t('addresses.title')} backLabel={tc('auth.back')} onBack={() => router.back()} />
      {addresses.data?.length === 0 ? (
        <View style={styles.empty}>
          <Text variant="title" weight="bold" style={styles.center}>
            {t('addresses.emptyTitle')}
          </Text>
          <Text tone="muted" style={styles.center}>
            {t('addresses.emptyBody')}
          </Text>
          <View style={styles.emptyButton}>
            <Button label={t('addresses.add')} onPress={add} />
          </View>
        </View>
      ) : addresses.data ? (
        <>
          <FlatList
            data={addresses.data}
            keyExtractor={(a) => a.id}
            renderItem={({ item }) => <AddressCard address={item} onEdit={() => router.push({ pathname: '/edit-address/[id]', params: { id: item.id } })} />}
            contentContainerStyle={styles.list}
          />
          <View style={[styles.foot, { paddingBottom: insets.bottom + spacing[4] }]}>
            {full && (
              <Text variant="caption" tone="muted" style={styles.center}>
                {t('addresses.limit', { max: MAX_SAVED_ADDRESSES })}
              </Text>
            )}
            <Button label={t('addresses.add')} onPress={add} disabled={full} />
          </View>
        </>
      ) : addresses.isError ? (
        <View style={styles.list}>
          <FormBanner tone="problem" message={tc('auth.failed')} />
          <Button label={tc('auth.reset.tryAgain')} onPress={() => void addresses.refetch()} loading={addresses.isFetching} />
        </View>
      ) : (
        <ActivityIndicator color={colors.brand.primary} style={styles.list} />
      )}
    </View>
  );
}

function AddressCard({ address, onEdit }: { address: SavedAddress; onEdit: () => void }) {
  const { t } = useTranslation('customer');
  return (
    <View style={styles.card}>
      <MenuIcon name="address" />
      <View style={styles.cardText}>
        <View style={styles.cardTitle}>
          <Text variant="button" weight="bold">
            {address.label}
          </Text>
          {address.isDefault && (
            <View style={styles.chip}>
              <Text variant="micro" weight="bold" style={styles.chipText}>
                {t('addresses.default')}
              </Text>
            </View>
          )}
        </View>
        <Text variant="label" numberOfLines={2}>
          {address.address}
        </Text>
        {address.note && (
          <Text variant="caption" tone="muted">
            {t('addresses.note', { note: address.note })}
          </Text>
        )}
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel={t('addresses.editLabel', { label: address.label })} onPress={onEdit} hitSlop={spacing[3]}>
        <Text variant="label" weight="bold" tone="brand">
          {t('addresses.edit')}
        </Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.neutral.bg },
  list: { padding: spacing[5], gap: spacing[3] },
  empty: { padding: spacing[6], paddingTop: spacing[8], gap: spacing[2], alignItems: 'stretch' },
  center: { textAlign: 'center' },
  emptyButton: { marginTop: spacing[5] },
  card: { flexDirection: 'row', gap: spacing[3], backgroundColor: colors.neutral.white, borderRadius: radius.card, borderWidth: 1, borderColor: colors.neutral.line, padding: spacing[4] },
  cardText: { flex: 1, gap: spacing[1] },
  cardTitle: { flexDirection: 'row', alignItems: 'center', gap: spacing[2] },
  chip: { backgroundColor: colors.blue.bg, borderRadius: radius.full, paddingHorizontal: spacing[2], paddingVertical: 2 },
  chipText: { color: colors.blue.text },
  foot: { gap: spacing[3], backgroundColor: colors.neutral.white, borderTopWidth: 1, borderTopColor: colors.neutral.line, paddingHorizontal: spacing[5], paddingTop: spacing[4] },
});
