import { colors, radius } from '@sernus/ui-tokens';
import { render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { FormBanner } from './form-banner.js';

const bannerStyle = () => StyleSheet.flatten(screen.getByTestId('form-banner').props.style);

// Decorative parts are hidden from screen readers, which RNTL skips unless asked.
const hidden = { includeHiddenElements: true };

describe('FormBanner', () => {
  it('shows a problem on red with a red ! mark, and is announced as an alert', async () => {
    await render(<FormBanner tone="problem" message="Too many wrong codes." />);

    expect(screen.getByText('Too many wrong codes.')).toBeOnTheScreen();
    expect(bannerStyle()).toMatchObject({ backgroundColor: colors.red.bg, borderRadius: radius.control });
    expect(StyleSheet.flatten(screen.getByTestId('form-banner-mark', hidden).props.style).backgroundColor).toBe(colors.red.solid);
    expect(screen.getByRole('alert')).toBeOnTheScreen();
  });

  it('shows information on blue with an i mark', async () => {
    await render(<FormBanner tone="info" message="We sent your code by SMS instead." />);

    expect(bannerStyle().backgroundColor).toBe(colors.blue.bg);
    expect(StyleSheet.flatten(screen.getByTestId('form-banner-mark', hidden).props.style).backgroundColor).toBe(colors.blue.text);
    expect(screen.getByText('i', hidden)).toBeOnTheScreen();
  });
});
