import { Button, FormBanner } from '@sernus/mobile-ui';
import { colors, spacing } from '@sernus/ui-tokens';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AddressForm } from '@/components/address-form';
import { useSavedAddresses } from '@/hooks/use-addresses';

/**
 * C08 Saved Addresses / Edit address (Not default, Delete address), opened from a list card's Edit.
 * An address that's no longer saved (deleted elsewhere, a broken link) says so, with Back.
 */
export function EditAddressScreen({ id }: { id: string }) {
  const { t } = useTranslation('customer');
  const { t: tc } = useTranslation('common');
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const addresses = useSavedAddresses();
  const address = addresses.data?.find((a) => a.id === id);

  if (address) return <AddressForm key={address.id} editing={address} />;
  return (
    <View style={[styles.screen, { paddingTop: insets.top + spacing[4] }]}>
      {addresses.data ? (
        <>
          <FormBanner tone="problem" message={t('addresses.gone')} />
          <Button variant="secondary" label={t('providerProfile.back')} onPress={() => router.back()} />
        </>
      ) : addresses.isError ? (
        <>
          <FormBanner tone="problem" message={tc('auth.failed')} />
          <Button label={tc('auth.reset.tryAgain')} onPress={() => void addresses.refetch()} loading={addresses.isFetching} />
        </>
      ) : (
        <ActivityIndicator color={colors.brand.primary} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.neutral.bg, padding: spacing[4], gap: spacing[3] },
});
