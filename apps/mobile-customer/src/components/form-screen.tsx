import { Text, TopBar } from '@sernus/mobile-ui';
import { colors, spacing } from '@sernus/ui-tokens';
import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';

export interface FormScreenProps {
  title: string;
  body: string;
  children: ReactNode;
  /** What the back chevron does; by default it leaves the screen. */
  onBack?: () => void;
}

/** A pushed form (log in, sign up, verify): back chevron, page title, grey intro, then the fields. */
export function FormScreen({ title, body, children, onBack }: FormScreenProps) {
  const { t } = useTranslation('common');
  const router = useRouter();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <TopBar backLabel={t('auth.back')} onBack={onBack ?? (() => router.back())} />
      <KeyboardAwareScrollView bottomOffset={spacing[6]} keyboardShouldPersistTaps="handled" contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + spacing[6] }]}>
        <Text variant="h1" weight="bold" accessibilityRole="header">
          {title}
        </Text>
        <Text tone="muted" style={styles.body}>
          {body}
        </Text>
        <View style={styles.fields}>{children}</View>
      </KeyboardAwareScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.neutral.bg },
  content: { paddingHorizontal: spacing[5], paddingTop: spacing[5] },
  body: { marginTop: spacing[2] },
  fields: { marginTop: spacing[6], gap: spacing[5] },
});
