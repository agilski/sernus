import { Text } from '@sernus/mobile-ui';
import { colors } from '@sernus/ui-tokens';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { G, Path, Svg } from 'react-native-svg';

const LOOP_A = 'M41.92 37.61 C39.93 38.88 37.81 39.98 35.4 40.6 C29.4 42.2 24.4 39 25.4 34.4 C26.2 30.6 31 29.4 34 31.4';
const LOOP_B = 'M22.08 32.39 C24.07 31.12 26.19 30.02 28.6 29.4 C34.6 27.8 39.6 31 38.6 35.6 C37.8 39.4 33 40.6 30 38.6';
/** The Home header's wordmark size (the h1 step); the account band draws it larger. */
const HEADER_WORD_SIZE = 26;
/** Wordmark tracking in the frames: -1.1 at 44 px. */
const WORD_TRACKING = -0.025;
const MARK_PER_EM = 0.0382;
const MARK_GAP_EM = 0.186;
/** The frames centre the mark on the lowercase letters, which sit lower than the text box's middle. */
const MARK_DROP_EM = 0.09;

export interface SernusLogoProps {
  /** Wordmark size in px; the mark scales with it. */
  wordSize?: number;
  /**
   * The colour of the outline under the mark's strokes, which keeps the two loops apart: the colour
   * the logo sits on (white on Home, the Eggshell band on the account screens), so no halo shows.
   */
  keyline?: string;
}
const OVERLAP = 'M25.4 34.4 C26.2 30.6 31 29.4 34 31.4';

/** One stroke of the mark with its white keyline underneath. */
const Stroke = ({ d, color, keyline }: { d: string; color: string; keyline: string }) => (
  <>
    <Path d={d} stroke={keyline} strokeWidth={10} />
    <Path d={d} stroke={color} strokeWidth={6.4} />
  </>
);

/**
 * The Sernus logo for the Home header (C01) and the account screens' band (C08): the two-loop mark and the "sernus" wordmark ("nus" in
 * Eggshell Deep). The wordmark is the logo, not copy, so it is drawn as is in every language.
 */
export function SernusLogo({ wordSize = HEADER_WORD_SIZE, keyline = colors.neutral.white }: SernusLogoProps = {}) {
  const { t } = useTranslation('common');
  // Only a resized logo fixes its size; the Home header keeps following the phone text size.
  const resized = wordSize !== HEADER_WORD_SIZE;
  const word = resized ? { fontSize: wordSize, lineHeight: Math.round(wordSize * 1.25), letterSpacing: WORD_TRACKING * wordSize } : undefined;
  // The C08 band draws the mark at 0.0382 × the wordmark size per mark unit, its ink about 0.19 em
  // before the "s"; the viewBox keeps 1.88 units of keyline room on the right, so the row gap is the rest.
  const mark = resized ? { width: 30 * MARK_PER_EM * wordSize, height: 20 * MARK_PER_EM * wordSize } : { width: 31, height: 24 };
  const gap = resized ? (MARK_GAP_EM - 1.88 * MARK_PER_EM) * wordSize : 2;
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={t('appName')} style={[styles.row, { gap }]}>
      <Svg testID="sernus-mark" style={resized ? { transform: [{ translateY: MARK_DROP_EM * wordSize }] } : undefined} width={mark.width} height={mark.height} viewBox="17 25 30 20">
        <G fill="none" strokeLinecap="round" strokeLinejoin="round">
          <Stroke d={LOOP_A} color={colors.brand.primary} keyline={keyline} />
          <Stroke d={LOOP_B} color={colors.brand.eggshellDeep} keyline={keyline} />
          <Stroke d={OVERLAP} color={colors.brand.primary} keyline={keyline} />
        </G>
      </Svg>
      {/* The frame draws the logo group at 1.1× (a 24 px wordmark): about 26 px Bold, the page title step
          (owner, 2026-12-30); the app loads Figtree up to 700, so Bold rather than ExtraBold. */}
      <Text variant="h1" weight="bold" style={[styles.word, word]} accessibilityRole="none">
        ser<Text variant="h1" weight="bold" style={[styles.nus, word]}>nus</Text>
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  word: { letterSpacing: -0.6, color: colors.brand.primary },
  nus: { color: colors.brand.eggshellDeep },
});
