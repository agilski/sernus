import { Text, TopBar } from '@sernus/mobile-ui';
import { colors, spacing } from '@sernus/ui-tokens';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/** Where Book now, Request a quote, chat and bookings lead until they are built (owner decided 2026-12-26). */
export default function ComingSoonRoute() {
  const { t } = useTranslation('customer');
  const router = useRouter();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <TopBar title={t('comingSoon.title')} backLabel={t('providerProfile.back')} onBack={() => router.back()} />
      <Text tone="muted" style={styles.body}>
        {t('comingSoon.body')}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.neutral.bg },
  body: { padding: spacing[4] },
});
