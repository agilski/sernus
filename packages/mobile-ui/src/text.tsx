import { colors, nativeFontFamily, typeScale } from '@sernus/ui-tokens';
import { Text as NativeText, StyleSheet, useWindowDimensions, type TextProps as NativeTextProps } from 'react-native';

export type TextVariant = keyof typeof typeScale;
export type TextWeight = keyof typeof nativeFontFamily;
export type TextTone = keyof typeof tones;

const tones = {
  default: colors.neutral.ink,
  muted: colors.neutral.muted,
  brand: colors.brand.primary,
  danger: colors.red.text,
  inverse: colors.neutral.white,
} as const;

/**
 * Text follows the phone's text size up to 1.5x, then stops (owner decided 2027-02-15): big enough to
 * help, small enough that headers, chips, tiles and tab labels still fit a 360 dp phone.
 */
export const MAX_FONT_SCALE = 1.5;

/**
 * How text follows the phone's text size. Up to the cap the phone scales it (keeping Android 14's gentler
 * growth for big type); past it the app turns that off and draws sizes x MAX_FONT_SCALE itself, because
 * React Native's `maxFontSizeMultiplier` has no effect on Android (it reads the font size before the
 * multiplier, and never caps the line height). Multiply font sizes and line heights by `scale`.
 */
export function useTextScale(): { allowFontScaling: boolean; scale: number } {
  const { fontScale } = useWindowDimensions();
  return fontScale > MAX_FONT_SCALE ? { allowFontScaling: false, scale: MAX_FONT_SCALE } : { allowFontScaling: true, scale: 1 };
}

const headings: ReadonlySet<TextVariant> = new Set(['h1', 'h2', 'h3']);

export interface TextProps extends NativeTextProps {
  /** A step of the Figtree type scale (default `body`). */
  variant?: TextVariant;
  weight?: TextWeight;
  tone?: TextTone;
}

/** Every piece of text in the apps: Figtree, a step of the type scale, a token colour. Headings read as headers. */
export function Text({ variant = 'body', weight = 'regular', tone = 'default', style, ...rest }: TextProps) {
  const type = typeScale[variant];
  const { allowFontScaling, scale } = useTextScale();
  return (
    <NativeText
      accessibilityRole={headings.has(variant) ? 'header' : undefined}
      allowFontScaling={allowFontScaling}
      maxFontSizeMultiplier={MAX_FONT_SCALE}
      {...rest}
      style={[styles.base, { fontFamily: nativeFontFamily[weight], fontSize: type.size * scale, lineHeight: type.lineHeight * scale, color: tones[tone] }, style]}
    />
  );
}

const styles = StyleSheet.create({
  base: { includeFontPadding: false },
});
