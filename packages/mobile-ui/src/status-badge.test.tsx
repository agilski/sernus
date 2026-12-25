import { colors, nativeFontFamily, radius } from '@sernus/ui-tokens';
import { render, screen } from '@testing-library/react-native';
import { I18nextProvider } from 'react-i18next';
import { StyleSheet } from 'react-native';

import { StatusBadge } from './status-badge.js';
import { i18n } from './testing/i18n.js';

describe('StatusBadge', () => {
  it('shows the status name in its colours', async () => {
    await render(<StatusBadge status="on_the_way" />);

    const label = screen.getByText('On the way');
    expect(StyleSheet.flatten(label.props.style).color).toBe(colors.bookingStatus.on_the_way.fg);
    expect(StyleSheet.flatten(screen.getByTestId('status-badge').props.style).backgroundColor).toBe(colors.bookingStatus.on_the_way.bg);
  });

  it('is the Figma chip: 24 tall (16 line + 4 above and below), 12 bold, 12 either side, fully round', async () => {
    await render(<StatusBadge status="booked" />);

    expect(StyleSheet.flatten(screen.getByTestId('status-badge').props.style)).toMatchObject({
      paddingHorizontal: 12,
      paddingVertical: 4,
      borderRadius: radius.full,
    });
    expect(StyleSheet.flatten(screen.getByText('Booked').props.style)).toMatchObject({
      fontFamily: nativeFontFamily.bold,
      fontSize: 12,
      lineHeight: 16,
    });
  });

  it('calls Finished "Payment due" in the customer app', async () => {
    await render(
      <I18nextProvider i18n={i18n} defaultNS="customer">
        <StatusBadge status="finished" />
      </I18nextProvider>,
    );

    expect(screen.getByText('Payment due')).toBeOnTheScreen();
  });

  it('calls it Finished for providers', async () => {
    await render(<StatusBadge status="finished" />);

    expect(screen.getByText('Finished')).toBeOnTheScreen();
  });

  it('reads as "Status: …" to screen readers', async () => {
    await render(<StatusBadge status="cancelled" />);

    expect(screen.getByLabelText('Status: Cancelled')).toBeOnTheScreen();
  });
});
