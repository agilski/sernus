import { Text, TopBar } from '@sernus/mobile-ui';
import { colors, radius, spacing } from '@sernus/ui-tokens';
import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';

import { SernusLogo } from './sernus-logo';

export interface FormScreenProps {
  title: string;
  body: string;
  children: ReactNode;
  /** What the back chevron does; by default it leaves the screen. */
  onBack?: () => void;
  /**
   * The account screens' brand band (C08): logo and tagline on Eggshell above a white card that holds
   * the form. `tall` is Log in, `regular` the other account screens; leave it out for settings forms.
   */
  band?: 'tall' | 'regular';
}

/** Band sizes from the C08 frames (390 wide): band height, logo top, wordmark size. */
const BANDS = {
  tall: { height: 268, logoTop: 104, wordSize: 44 },
  regular: { height: 224, logoTop: 82, wordSize: 38 },
} as const;
/** How far the card climbs over the band. */
const CARD_OVERLAP = 28;

/** A pushed form (log in, sign up, verify): back chevron, page title, grey intro, then the fields. */
export function FormScreen({ title, body, children, onBack, band }: FormScreenProps) {
  const { t } = useTranslation('common');
  const { t: tc } = useTranslation('customer');
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const back = onBack ?? (() => router.back());
  if (band) {
    const size = BANDS[band];
    return (
      <View style={styles.screen}>
        <KeyboardAwareScrollView bottomOffset={spacing[6]} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: insets.bottom + spacing[6] }}>
          <View testID="brand-band" style={[styles.band, { minHeight: insets.top + size.height, height: insets.top + size.height, paddingTop: insets.top + size.logoTop }]}>
            <SernusLogo wordSize={size.wordSize} keyline={colors.brand.primaryLight} />
            <Text variant="bodyLg" weight="medium" tone="muted" style={styles.tagline}>
              {tc('accountBand.tagline')}
            </Text>
          </View>
          <View testID="form-card" style={styles.card}>
            <Text variant="h1" weight="bold" accessibilityRole="header">
              {title}
            </Text>
            <Text tone="muted" style={styles.body}>
              {body}
            </Text>
            <View style={styles.fields}>{children}</View>
          </View>
        </KeyboardAwareScrollView>
        <View pointerEvents="box-none" style={[styles.barOverBand, { paddingTop: insets.top }]}>
          <TopBar backLabel={t('auth.back')} onBack={back} />
        </View>
      </View>
    );
  }
  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <TopBar backLabel={t('auth.back')} onBack={back} />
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
  band: { backgroundColor: colors.brand.primaryLight, paddingHorizontal: spacing[6] + 2 },
  tagline: { marginTop: spacing[2] },
  card: {
    marginTop: -CARD_OVERLAP,
    marginHorizontal: spacing[3],
    paddingHorizontal: spacing[4],
    paddingVertical: spacing[6],
    borderRadius: radius.sheet,
    borderWidth: 1,
    borderColor: colors.neutral.line,
    backgroundColor: colors.neutral.white,
  },
  barOverBand: { position: 'absolute', top: 0, left: 0, right: 0 },
});
