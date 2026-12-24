import { Text } from '@sernus/mobile-ui';
import { colors, spacing } from '@sernus/ui-tokens';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

/** Provider staff sign-in with phone number and password. */
export function SignInScreen() {
  const { t } = useTranslation('common');
  return (
    <View style={styles.container}>
      <Text variant="h1" weight="bold" tone="brand">
        {t('providerAppName')}
      </Text>
      <Text variant="bodyLg" tone="secondary" style={styles.body}>
        {t('auth.signInBody')}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'center', padding: spacing[6], backgroundColor: colors.neutral[0] },
  body: { marginTop: spacing[2] },
});
