import { spacing } from '@sernus/ui-tokens';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet } from 'react-native';

import { useSession } from '@/hooks/use-session';

import { Avatar } from './avatar';

/** Home header's avatar for a logged-in customer: opens Profile (C01 Home, C08 Profile). */
export function ProfileButton() {
  const { t } = useTranslation('customer');
  const router = useRouter();
  const session = useSession();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={t('home.openProfile')} onPress={() => router.push('/profile')} hitSlop={spacing[2]} style={styles.button}>
      <Avatar name={session.data?.name ?? ''} size={32} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { marginRight: spacing[4] },
});
