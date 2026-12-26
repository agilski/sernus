import { Text, TopBar } from '@sernus/mobile-ui';
import { colors, spacing } from '@sernus/ui-tokens';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/** Provider profile: a placeholder until roadmap 15.2's profile slice builds the C02 screen. */
export default function ProviderProfileRoute() {
  const { t } = useTranslation();
  const { t: tc } = useTranslation('common');
  const router = useRouter();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <TopBar title={t('tabs.providers')} backLabel={tc('auth.back')} onBack={() => router.back()} />
      <Text tone="muted" style={styles.body}>
        {t('tabs.providers')}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.neutral.bg },
  body: { padding: spacing[4] },
});
