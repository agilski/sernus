import { Button, Text } from '@sernus/mobile-ui';
import { colors, spacing } from '@sernus/ui-tokens';
import { useRouter } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';

import { BottomSheet } from './bottom-sheet';

export interface LogInGateProps {
  open: boolean;
  onClose: () => void;
  title: string;
  body: string;
}

/** C08 Log in gate: what a guest sees when an action needs an account (Save provider, later Book now, Chat). */
export function LogInGate({ open, onClose, title, body }: LogInGateProps) {
  const { t } = useTranslation('customer');
  const router = useRouter();
  const go = (path: '/log-in' | '/sign-up') => {
    onClose();
    router.push(path);
  };
  return (
    <BottomSheet isPresented={open} onDismiss={onClose} containerColor={colors.neutral.white}>
      <View style={styles.content}>
        <Text variant="h3" weight="bold" accessibilityRole="header">
          {title}
        </Text>
        <Text tone="muted" style={styles.body}>
          {body}
        </Text>
        <View style={styles.buttons}>
          <Button label={t('gate.logIn')} onPress={() => go('/log-in')} />
          <Button label={t('gate.createAccount')} variant="secondary" onPress={() => go('/sign-up')} />
        </View>
        <Text variant="caption" tone="muted" style={styles.note}>
          {t('gate.keepBrowsing')}
        </Text>
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing[5], paddingTop: spacing[4], paddingBottom: spacing[6] },
  body: { marginTop: spacing[2] },
  buttons: { marginTop: spacing[6], gap: spacing[3] },
  note: { marginTop: spacing[4], textAlign: 'center' },
});
