import { colors } from '@sernus/ui-tokens';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet, Text } from 'react-native';

import { TopBar } from './top-bar.js';

const barStyle = () => StyleSheet.flatten(screen.getByTestId('top-bar').props.style);

describe('TopBar', () => {
  it('has a back button that goes back', async () => {
    const onBack = jest.fn();
    await render(<TopBar backLabel="Back" onBack={onBack} />);

    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(barStyle()).toMatchObject({ height: 56, backgroundColor: 'transparent' });
  });

  it('shows a title as a header on white with a line under it', async () => {
    await render(<TopBar backLabel="Back" onBack={() => {}} title="Profile" />);

    expect(screen.getByRole('header', { name: 'Profile' })).toBeOnTheScreen();
    expect(barStyle()).toMatchObject({ backgroundColor: colors.neutral.white, borderBottomColor: colors.neutral.line });
  });

  it('shows something at the right end', async () => {
    await render(<TopBar backLabel="Back" onBack={() => {}} title="SRN-2611-4821" trailing={<Text>Booked</Text>} />);

    expect(screen.getByText('Booked')).toBeOnTheScreen();
  });
});
