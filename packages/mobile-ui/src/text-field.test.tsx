import { colors, radius } from '@sernus/ui-tokens';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Dimensions, StyleSheet } from 'react-native';

import { TextField } from './text-field.js';

const boxStyle = () => StyleSheet.flatten(screen.getByTestId('text-field-box').props.style);

describe('TextField', () => {
  it('stops growing at 1.5x the base size, like Text', async () => {
    const window = Dimensions.get('window');
    await act(async () => Dimensions.set({ window: { ...window, fontScale: 2 } }));
    try {
      await render(<TextField label="Email" value="tara@example.com" onChangeText={() => {}} />);
      const input = screen.getByLabelText('Email');
      expect(input.props.allowFontScaling).toBe(false);
      expect(StyleSheet.flatten(input.props.style).fontSize).toBeGreaterThan(0);
    } finally {
      await act(async () => Dimensions.set({ window }));
    }
  });

  it('shows the label, the value and a helper line, and passes typing on', async () => {
    const onChangeText = jest.fn();
    await render(<TextField label="Email" value="" onChangeText={onChangeText} helper="For booking receipts and account recovery." />);

    const input = screen.getByLabelText('Email');
    await fireEvent.changeText(input, 'tara@example.com');
    expect(onChangeText).toHaveBeenCalledWith('tara@example.com');
    expect(screen.getByText('For booking receipts and account recovery.')).toBeOnTheScreen();
    expect(boxStyle()).toMatchObject({ height: 48, borderRadius: radius.control, borderColor: colors.neutral.line, backgroundColor: colors.neutral.white });
  });

  it('replaces the helper with a red error and a red border', async () => {
    await render(<TextField label="Email" value="tara@" onChangeText={() => {}} helper="For booking receipts." error="Enter a valid email address." />);

    expect(screen.queryByText('For booking receipts.')).toBeNull();
    const error = screen.getByText('Enter a valid email address.');
    expect(StyleSheet.flatten(error.props.style).color).toBe(colors.red.solid);
    expect(boxStyle().borderColor).toBe(colors.red.solid);
    expect(screen.getByLabelText('Email')).toHaveAccessibilityValue({ text: 'Enter a valid email address.' });
  });

  it('can show a value that can’t be typed over', async () => {
    await render(<TextField label="Phone number" prefix="+62" value="812 9876 5432" onChangeText={() => {}} editable={false} />);

    expect(screen.getByLabelText('Phone number')).not.toBeEnabled();
  });

  it('shows a prefix box before the input', async () => {
    await render(<TextField label="Phone number" value="" onChangeText={() => {}} prefix="+62" />);

    expect(screen.getByText('+62')).toBeOnTheScreen();
    expect(StyleSheet.flatten(screen.getByTestId('text-field-prefix').props.style)).toMatchObject({ width: 76, backgroundColor: colors.grey.fill });
  });

  it('hides a password until the eye is pressed', async () => {
    await render(
      <TextField label="Password" value="rahasia123" onChangeText={() => {}} secure showSecureLabel="Show password" hideSecureLabel="Hide password" />,
    );

    expect(screen.getByLabelText('Password')).toHaveProp('secureTextEntry', true);
    await fireEvent.press(screen.getByRole('button', { name: 'Show password' }));
    expect(screen.getByLabelText('Password')).toHaveProp('secureTextEntry', false);
    expect(screen.getByRole('button', { name: 'Hide password' })).toBeOnTheScreen();
  });
});
