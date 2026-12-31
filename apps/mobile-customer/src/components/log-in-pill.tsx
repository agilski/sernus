import { Text } from '@sernus/mobile-ui';
import { colors, radius, spacing } from '@sernus/ui-tokens';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet } from 'react-native';

/** Home header's Log in for guests (C01 Home / Logged out): a white pill with a Very Peri outline. */
export function LogInPill() {
  const { t } = useTranslation('common');
  const router = useRouter();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={t('auth.logIn.submit')} onPress={() => router.push('/log-in')} style={styles.pill} hitSlop={spacing[2]}>
      <Text variant="label" weight="bold" tone="brand">
        {t('auth.logIn.submit')}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pill: {
    minHeight: 32,
    flexShrink: 0,
    paddingHorizontal: spacing[4],
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.brand.primary,
    backgroundColor: colors.neutral.white,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: spacing[4],
  },
});
