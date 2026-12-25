import { colors, nativeFontFamily, radius } from '@sernus/ui-tokens';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { Button } from './button.js';

const styleOf = (id: string) => StyleSheet.flatten(screen.getByTestId(id).props.style);

describe('Button', () => {
  it('is the Figma main button: Very Peri, 52 tall, 12 corners, white 15 semibold label', async () => {
    const onPress = jest.fn();
    await render(<Button label="Log in" onPress={onPress} testID="btn" />);

    expect(styleOf('btn')).toMatchObject({ backgroundColor: colors.brand.primary, height: 52, borderRadius: radius.control });
    expect(StyleSheet.flatten(screen.getByText('Log in').props.style)).toMatchObject({
      color: colors.neutral.white,
      fontFamily: nativeFontFamily.semibold,
      fontSize: 15,
    });
    await fireEvent.press(screen.getByRole('button', { name: 'Log in' }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('draws the secondary button white with a line border and dark label, 48 tall when medium', async () => {
    await render(<Button label="Create account" variant="secondary" size="md" onPress={() => {}} testID="btn" />);

    expect(styleOf('btn')).toMatchObject({ backgroundColor: colors.neutral.white, borderColor: colors.neutral.line, height: 48 });
    expect(StyleSheet.flatten(screen.getByText('Create account').props.style).color).toBe(colors.neutral.ink);
  });

  it('draws the danger button filled red with a white label (Log out, Delete account confirms)', async () => {
    await render(<Button label="Delete account" variant="danger" onPress={() => {}} testID="btn" />);

    expect(styleOf('btn').backgroundColor).toBe(colors.action.delete);
    expect(StyleSheet.flatten(screen.getByText('Delete account').props.style).color).toBe(colors.neutral.white);
  });

  it('greys out and ignores presses while disabled', async () => {
    const onPress = jest.fn();
    await render(<Button label="Verify" disabled onPress={onPress} testID="btn" />);

    expect(styleOf('btn').backgroundColor).toBe(colors.grey.fill);
    expect(StyleSheet.flatten(screen.getByText('Verify').props.style).color).toBe(colors.grey.placeholder);
    expect(screen.getByRole('button', { name: 'Verify' })).toBeDisabled();
    await fireEvent.press(screen.getByRole('button', { name: 'Verify' }));
    expect(onPress).not.toHaveBeenCalled();
  });

  it('shows a spinner, reads as busy and ignores presses while loading', async () => {
    const onPress = jest.fn();
    await render(<Button label="Log in" loading onPress={onPress} />);

    const button = screen.getByRole('button', { name: 'Log in' });
    expect(button).toBeBusy();
    expect(screen.getByTestId('button-spinner')).toBeOnTheScreen();
    await fireEvent.press(button);
    expect(onPress).not.toHaveBeenCalled();
  });
});
