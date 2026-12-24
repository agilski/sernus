import { colors, nativeFontFamily, typeScale } from '@sernus/ui-tokens';
import { render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { Text } from './text.js';

const styleOf = (text: string) => StyleSheet.flatten(screen.getByText(text).props.style);

describe('Text', () => {
  it('writes body text in Figtree regular, dark, by default', async () => {
    await render(<Text>Hello</Text>);

    expect(styleOf('Hello')).toMatchObject({
      fontFamily: nativeFontFamily.regular,
      fontSize: typeScale.body.size,
      lineHeight: typeScale.body.lineHeight,
      color: colors.neutral[900],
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
    ['default', colors.neutral[900]],
    ['secondary', colors.neutral[700]],
    ['muted', colors.neutral[500]],
    ['brand', colors.brand.primary],
    ['danger', colors.status.danger],
    ['inverse', colors.neutral[0]],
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
