import { colors, nativeFontFamily, typeScale } from '@sernus/ui-tokens';
import { act, render, screen } from '@testing-library/react-native';
import { Dimensions, StyleSheet } from 'react-native';

import { MAX_FONT_SCALE, Text } from './text.js';

const styleOf = (text: string) => StyleSheet.flatten(screen.getByText(text).props.style);
const window = Dimensions.get('window');
const setFontScale = (fontScale: number) => act(async () => Dimensions.set({ window: { ...window, fontScale }, screen: { ...Dimensions.get('screen'), fontScale } }));
afterEach(async () => {
  await setFontScale(1);
});

describe('Text', () => {
  it('lets the phone scale text up to 1.5x (owner decided 2027-02-15)', async () => {
    await setFontScale(1.3);
    await render(<Text>Big</Text>);
    expect(screen.getByText('Big').props.allowFontScaling).not.toBe(false);
    expect(styleOf('Big')).toMatchObject({ fontSize: typeScale.body.size, lineHeight: typeScale.body.lineHeight });
  });

  it('stops at 1.5x past that: draws the capped size itself (React Native ignores maxFontSizeMultiplier on Android)', async () => {
    await setFontScale(2);
    await render(<Text variant="h2">Big</Text>);
    expect(screen.getByText('Big').props.allowFontScaling).toBe(false);
    expect(styleOf('Big')).toMatchObject({ fontSize: typeScale.h2.size * MAX_FONT_SCALE, lineHeight: typeScale.h2.lineHeight * MAX_FONT_SCALE });
    expect(MAX_FONT_SCALE).toBe(1.5);
  });

  it('writes body text in Figtree regular, dark, by default', async () => {
    await render(<Text>Hello</Text>);

    expect(styleOf('Hello')).toMatchObject({
      fontFamily: nativeFontFamily.regular,
      fontSize: typeScale.body.size,
      lineHeight: typeScale.body.lineHeight,
      color: colors.neutral.ink,
    });
  });

  it('takes a step of the type scale, a weight and a tone', async () => {
    await render(
      <Text variant="h2" weight="bold" tone="brand">
        Booked
      </Text>,
    );

    expect(styleOf('Booked')).toMatchObject({
      fontFamily: nativeFontFamily.bold,
      fontSize: typeScale.h2.size,
      lineHeight: typeScale.h2.lineHeight,
      color: colors.brand.primary,
    });
  });

  it.each([
    ['default', colors.neutral.ink],
    ['muted', colors.neutral.muted],
    ['brand', colors.brand.primary],
    ['danger', colors.red.text],
    ['inverse', colors.neutral.white],
  ] as const)('writes the %s tone in its token colour', async (tone, color) => {
    await render(<Text tone={tone}>Tone</Text>);

    expect(styleOf('Tone').color).toBe(color);
  });

  it('lets a screen add its own style last', async () => {
    await render(<Text style={{ textAlign: 'center' }}>Centred</Text>);

    expect(styleOf('Centred').textAlign).toBe('center');
  });

  it('marks headings for screen readers', async () => {
    await render(<Text variant="h1">My bookings</Text>);

    expect(screen.getByRole('header', { name: 'My bookings' })).toBeOnTheScreen();
  });
});
