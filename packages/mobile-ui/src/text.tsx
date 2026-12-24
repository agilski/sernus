import { colors, nativeFontFamily, typeScale } from '@sernus/ui-tokens';
import { Text as NativeText, StyleSheet, type TextProps as NativeTextProps } from 'react-native';

export type TextVariant = keyof typeof typeScale;
export type TextWeight = keyof typeof nativeFontFamily;
export type TextTone = keyof typeof tones;

const tones = {
  default: colors.neutral[900],
  secondary: colors.neutral[700],
  muted: colors.neutral[500],
  brand: colors.brand.primary,
  danger: colors.status.danger,
  inverse: colors.neutral[0],
} as const;

const headings: ReadonlySet<TextVariant> = new Set(['h1', 'h2', 'h3']);

export interface TextProps extends NativeTextProps {
  /** A step of the Figtree type scale (default `body`). */
  variant?: TextVariant;
  weight?: TextWeight;
  tone?: TextTone;
}

/** Every piece of text in the apps: Figtree, a step of the type scale, a token colour. Headings read as headers. */
export function Text({ variant = 'body', weight = 'regular', tone = 'default', style, ...rest }: TextProps) {
  const scale = typeScale[variant];
  return (
    <NativeText
      accessibilityRole={headings.has(variant) ? 'header' : undefined}
      {...rest}
      style={[styles.base, { fontFamily: nativeFontFamily[weight], fontSize: scale.size, lineHeight: scale.lineHeight, color: tones[tone] }, style]}
    />
  );
}

const styles = StyleSheet.create({
  base: { includeFontPadding: false },
});
