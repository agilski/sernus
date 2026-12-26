import type { OngoingService } from '@sernus/contracts';
import { Button, Text } from '@sernus/mobile-ui';
import { colors, spacing } from '@sernus/ui-tokens';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { FooterMode } from '@/utils/profile-rules';

export interface ProfileFooterProps {
  mode: FooterMode;
  /** Book now, or Request a quote for a provider that only quotes. */
  main: 'book' | 'quote';
  ongoing: OngoingService | null;
  /** "AC cleaning · Fri 14 Nov" or "New building AC setup · Quote requested". */
  ongoingLine: string | null;
  /** "AC Teknik Jaya doesn't serve your Office address". */
  outOfAreaLine: string | null;
  onMain: () => void;
  onAsk: () => void;
  onViewOngoing: () => void;
}

/**
 * The profile's bottom bar: Ask a question + Book now (or Request a quote); greyed outside its cities
 * (with the line why) or while bookings are paused ("Not taking bookings right now", no reason); View booking / View quote + Chat
 * while a service is going.
 */
export function ProfileFooter({ mode, main, ongoing, ongoingLine, outOfAreaLine, onMain, onAsk, onViewOngoing }: ProfileFooterProps) {
  const { t } = useTranslation('customer');
  const copy = 'providerProfile';
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.bar, { paddingBottom: insets.bottom + spacing[4] }]}>
      {mode === 'ongoing' && ongoingLine ? (
        <View style={styles.line}>
          <Text variant="caption" tone="muted">
            {t(`${copy}.ongoingLabel`)}
          </Text>
          <Text variant="label" weight="bold" numberOfLines={1} style={styles.ongoing}>
            {ongoingLine}
          </Text>
        </View>
      ) : null}
      {mode === 'paused' ? (
        <Text variant="caption" weight="semibold" tone="muted" style={[styles.line, styles.center]}>
          {t(`${copy}.notTaking`)}
        </Text>
      ) : null}
      {mode === 'outOfArea' && outOfAreaLine ? (
        <Text variant="caption" weight="bold" style={[styles.line, styles.warning]}>
          {outOfAreaLine}
        </Text>
      ) : null}
      {mode === 'ongoing' ? (
        <View style={styles.buttons}>
          <View style={styles.other}>
            <Button variant="secondary" label={t(`${copy}.chat`)} onPress={onAsk} />
          </View>
          <View style={styles.main}>
            <Button label={ongoing?.type === 'quote' ? t(`${copy}.viewQuote`) : t(`${copy}.viewBooking`)} onPress={onViewOngoing} />
          </View>
        </View>
      ) : (
        <View style={styles.buttons}>
          <View style={styles.other}>
            <Button variant="secondary" label={t(`${copy}.askQuestion`)} onPress={onAsk} />
          </View>
          <View style={styles.main}>
            <Button label={main === 'book' ? t(`${copy}.bookNow`) : t(`${copy}.requestQuote`)} onPress={onMain} disabled={mode !== 'book'} />
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { backgroundColor: colors.neutral.white, borderTopWidth: 1, borderColor: colors.neutral.line, paddingHorizontal: spacing[4], paddingTop: spacing[4], gap: spacing[3] },
  line: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing[3] },
  ongoing: { flexShrink: 1 },
  center: { textAlign: 'center' },
  warning: { color: colors.amber.text },
  /** Figma: the other button 140 wide, the main one 208 (main on the right, design.md → Button order). */
  buttons: { flexDirection: 'row', gap: spacing[3] },
  other: { flex: 2 },
  main: { flex: 3 },
});
