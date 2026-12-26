import { Id } from '@sernus/contracts';
import { Button, FormBanner } from '@sernus/mobile-ui';
import { colors, spacing } from '@sernus/ui-tokens';
import { useLocalSearchParams, useRouter } from 'expo-router';
import type { ComponentType } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/** The provider pages' routes: the id from the link, checked; a broken link shows "not on Sernus" with Back. */
export function ProviderRoute({ screen: Screen }: { screen: ComponentType<{ id: string }> }) {
  const { id } = useLocalSearchParams<{ id: string }>();
  const parsed = Id.safeParse(id);
  if (parsed.success) return <Screen id={parsed.data} />;
  return <BrokenLink />;
}

function BrokenLink() {
  const { t } = useTranslation('customer');
  const router = useRouter();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.screen, { paddingTop: insets.top + spacing[4] }]}>
      <FormBanner tone="problem" message={t('providerProfile.notFound')} />
      <Button variant="secondary" label={t('providerProfile.back')} onPress={() => router.back()} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.neutral.bg, padding: spacing[4], gap: spacing[3] },
});
