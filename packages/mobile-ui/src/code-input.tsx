import { colors, radius, spacing } from '@sernus/ui-tokens';
import { useRef, type ComponentRef } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';

import { MAX_FONT_SCALE, Text, useTextScale } from './text.js';

export const CODE_LENGTH = 6;

export interface CodeInputProps {
  /** Read by screen readers (the boxes themselves are hidden from them). */
  label: string;
  value: string;
  onChangeText: (code: string) => void;
  /** Wrong or expired code: every box turns red. */
  error?: boolean;
  editable?: boolean;
  autoFocus?: boolean;
}

/**
 * The 6-digit code as six boxes (52 × 56, 12 corners). One hidden input takes the typing, a paste and
 * the code Android or iOS offers from the SMS; the box after the last digit is marked Very Peri.
 */
export function CodeInput({ label, value, onChangeText, error = false, editable = true, autoFocus = false }: CodeInputProps) {
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const textScale = useTextScale();
  const digits = value.split('');

  return (
    <Pressable onPress={() => input.current?.focus()} accessible={false}>
      <View style={styles.row} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        {Array.from({ length: CODE_LENGTH }, (_, index) => {
          const border = error ? colors.red.solid : editable && index === digits.length ? colors.brand.primary : colors.neutral.line;
          return (
            <View key={index} testID={`code-box-${index}`} style={[styles.box, { borderColor: border }]}>
              <Text variant="h2" weight="bold">
                {digits[index] ?? ''}
              </Text>
            </View>
          );
        })}
      </View>
      <TextInput
        allowFontScaling={textScale.allowFontScaling}
        maxFontSizeMultiplier={MAX_FONT_SCALE}
        ref={input}
        accessibilityLabel={label}
        value={value}
        onChangeText={(text) => onChangeText(text.replace(/\D/g, '').slice(0, CODE_LENGTH))}
        keyboardType="number-pad"
        autoComplete="one-time-code"
        textContentType="oneTimeCode"
        editable={editable}
        autoFocus={autoFocus}
        caretHidden
        style={styles.hidden}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: spacing[2] },
  box: {
    flex: 1,
    maxWidth: 52,
    height: 56,
    borderRadius: radius.control,
    borderWidth: 1.5,
    backgroundColor: colors.neutral.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hidden: { position: 'absolute', width: '100%', height: '100%', opacity: 0 },
});
