import { colors, nativeFontFamily, radius, spacing, typeScale } from '@sernus/ui-tokens';
import { useState } from 'react';
import { Pressable, StyleSheet, TextInput, View, type TextInputProps } from 'react-native';
import { Circle, Line, Path, Svg } from 'react-native-svg';

import { MAX_FONT_SCALE, Text, useTextScale } from './text.js';

type InputProps = Pick<
  TextInputProps,
  'autoCapitalize' | 'autoComplete' | 'autoCorrect' | 'keyboardType' | 'placeholder' | 'returnKeyType' | 'onSubmitEditing' | 'textContentType' | 'onBlur' | 'maxLength' | 'editable'
>;

export interface TextFieldProps extends InputProps {
  label: string;
  value: string;
  onChangeText: (text: string) => void;
  /** Grey line under the field; an error replaces it. */
  helper?: string;
  /** Red line under the field and a red border; screen readers hear it with the field. */
  error?: string;
  /** A fixed box before the input, such as `+62`. */
  prefix?: string;
  /** A password: hidden, with an eye button that shows it. Needs both eye labels. */
  secure?: boolean;
  showSecureLabel?: string;
  hideSecureLabel?: string;
  testID?: string;
}

/** A labelled form field as the Figma frames draw it: 48 tall, 12 corners, line border, red when wrong. */
export function TextField({
  label,
  value,
  onChangeText,
  helper,
  error,
  prefix,
  secure = false,
  showSecureLabel,
  hideSecureLabel,
  testID,
  ...input
}: TextFieldProps) {
  const [hidden, setHidden] = useState(true);
  const textScale = useTextScale();
  const border = error ? colors.red.solid : colors.neutral.line;

  return (
    <View testID={testID}>
      <Text variant="label" weight="semibold" style={styles.label}>
        {label}
      </Text>
      <View style={styles.row}>
        {prefix !== undefined && (
          <View testID="text-field-prefix" style={styles.prefix}>
            <Text variant="body" weight="semibold">
              {prefix}
            </Text>
          </View>
        )}
        <View testID="text-field-box" style={[styles.box, { borderColor: border }]}>
          <TextInput
            allowFontScaling={textScale.allowFontScaling}
            maxFontSizeMultiplier={MAX_FONT_SCALE}
            {...input}
            accessibilityLabel={label}
            accessibilityValue={error ? { text: error } : undefined}
            value={value}
            onChangeText={onChangeText}
            secureTextEntry={secure && hidden}
            placeholderTextColor={colors.grey.placeholder}
            style={[styles.input, { fontSize: typeScale.body.size * textScale.scale }]}
          />
          {secure && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={hidden ? showSecureLabel : hideSecureLabel}
              hitSlop={spacing[3]}
              onPress={() => setHidden((h) => !h)}
              style={styles.eye}
            >
              <EyeIcon crossed={!hidden} />
            </Pressable>
          )}
        </View>
      </View>
      {error ? (
        <Text variant="caption" weight="medium" style={[styles.note, { color: colors.red.solid }]}>
          {error}
        </Text>
      ) : helper ? (
        <Text variant="caption" tone="muted" style={styles.note}>
          {helper}
        </Text>
      ) : null}
    </View>
  );
}

/** The Figma field eye (1.6 line, muted); crossed while the password shows. */
function EyeIcon({ crossed }: { crossed: boolean }) {
  return (
    <Svg width={20} height={20} viewBox="0 0 20 20" fill="none" stroke={colors.neutral.muted} strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M1 10 Q10 2 19 10 Q10 18 1 10 Z" />
      <Circle cx={10} cy={10} r={2.6} />
      {crossed && <Line x1={3} y1={17} x2={17} y2={3} />}
    </Svg>
  );
}

const styles = StyleSheet.create({
  label: { marginBottom: spacing[2] },
  row: { flexDirection: 'row', gap: spacing[2] },
  prefix: {
    width: 76,
    height: 48,
    borderRadius: radius.control,
    borderWidth: 1.5,
    borderColor: colors.neutral.line,
    backgroundColor: colors.grey.fill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  box: {
    flex: 1,
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radius.control,
    borderWidth: 1.5,
    backgroundColor: colors.neutral.white,
    paddingHorizontal: spacing[4],
  },
  input: {
    flex: 1,
    height: '100%',
    fontFamily: nativeFontFamily.regular,
    fontSize: typeScale.body.size,
    color: colors.neutral.ink,
    padding: 0,
  },
  eye: { marginLeft: spacing[2] },
  note: { marginTop: spacing[2] },
});
