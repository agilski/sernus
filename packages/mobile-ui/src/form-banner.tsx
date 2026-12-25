import { colors, radius, spacing } from '@sernus/ui-tokens';
import { StyleSheet, View } from 'react-native';

import { Text } from './text.js';

export type FormBannerTone = 'problem' | 'info';

export interface FormBannerProps {
  tone: FormBannerTone;
  message: string;
}

const looks = {
  problem: { bg: colors.red.bg, mark: colors.red.solid, glyph: '!' },
  info: { bg: colors.blue.bg, mark: colors.blue.text, glyph: 'i' },
} as const;

/** The note at the top of a form (wrong password, too many codes, sent by SMS); read out when it appears. */
export function FormBanner({ tone, message }: FormBannerProps) {
  const look = looks[tone];
  return (
    <View testID="form-banner" accessible accessibilityLabel={message} accessibilityRole="alert" accessibilityLiveRegion="polite" style={[styles.banner, { backgroundColor: look.bg }]}>
      <View testID="form-banner-mark" style={[styles.mark, { backgroundColor: look.mark }]} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        <Text variant="label" weight="bold" tone="inverse">
          {look.glyph}
        </Text>
      </View>
      <Text variant="label" weight="medium" style={styles.message}>
        {message}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: { flexDirection: 'row', alignItems: 'center', gap: spacing[3], borderRadius: radius.control, paddingVertical: spacing[3], paddingHorizontal: spacing[3] },
  mark: { width: 20, height: 20, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center' },
  message: { flex: 1 },
});
