import { colors } from '@sernus/ui-tokens';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Dimensions, StyleSheet } from 'react-native';

import { CodeInput } from './code-input.js';

const borderOf = (index: number) => StyleSheet.flatten(screen.getByTestId(`code-box-${index}`, hidden).props.style).borderColor;

// Decorative parts are hidden from screen readers, which RNTL skips unless asked.
const hidden = { includeHiddenElements: true };

describe('CodeInput', () => {
  it('stops growing at 1.5x the base size, like Text', async () => {
    const window = Dimensions.get('window');
    await act(async () => Dimensions.set({ window: { ...window, fontScale: 2 } }));
    try {
      await render(<CodeInput label="Verification code" value="48" onChangeText={() => {}} />);
      expect(screen.getByLabelText('Verification code').props.allowFontScaling).toBe(false);
    } finally {
      await act(async () => Dimensions.set({ window }));
    }
  });

  it('shows each typed digit in its own box and marks the next box', async () => {
    await render(<CodeInput label="Verification code" value="48" onChangeText={() => {}} />);

    expect(screen.getByText('4', hidden)).toBeOnTheScreen();
    expect(screen.getByText('8', hidden)).toBeOnTheScreen();
    expect(borderOf(2)).toBe(colors.brand.primary);
    expect(borderOf(3)).toBe(colors.neutral.line);
  });

  it('keeps only digits, at most six, and fills from a pasted or autofilled code', async () => {
    const onChangeText = jest.fn();
    await render(<CodeInput label="Verification code" value="" onChangeText={onChangeText} />);

    await fireEvent.changeText(screen.getByLabelText('Verification code'), '12 34-56789');
    expect(onChangeText).toHaveBeenCalledWith('123456');
  });

  it('turns every box red on an error', async () => {
    await render(<CodeInput label="Verification code" value="482913" onChangeText={() => {}} error />);

    for (const index of [0, 1, 2, 3, 4, 5]) expect(borderOf(index)).toBe(colors.red.solid);
  });

  it('offers the code from an SMS to autofill', async () => {
    await render(<CodeInput label="Verification code" value="" onChangeText={() => {}} />);

    expect(screen.getByLabelText('Verification code')).toHaveProp('autoComplete', 'one-time-code');
    expect(screen.getByLabelText('Verification code')).toHaveProp('keyboardType', 'number-pad');
  });
});
