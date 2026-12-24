import { colors, nativeFontFamily, spacing, typeScale } from '@sernus/ui-tokens';
import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, View } from 'react-native';

/** Provider staff sign-in with phone number and password. */
export function SignInScreen() {
  const { t } = useTranslation('common');
  return (
    <View style={styles.container}>
      <Text style={styles.title}>{t('providerAppName')}</Text>
      <Text style={styles.body}>{t('auth.signInBody')}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'center', padding: spacing[6], backgroundColor: colors.neutral[0] },
  title: {
    fontFamily: nativeFontFamily.bold,
    fontSize: typeScale.h1.size,
    lineHeight: typeScale.h1.lineHeight,
    color: colors.brand.primary,
  },
  body: {
    fontFamily: nativeFontFamily.regular,
    fontSize: typeScale.bodyLg.size,
    lineHeight: typeScale.bodyLg.lineHeight,
    color: colors.neutral[700],
    marginTop: spacing[2],
  },
});
