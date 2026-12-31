import { messages } from '@sernus/i18n';
import { render, screen } from '@testing-library/react-native';
import { StyleSheet, Text } from 'react-native';

import { FormScreen } from './form-screen';

jest.mock('expo-router', () => jest.requireActual<typeof import('@/utils/test-router')>('@/utils/test-router').expoRouter);

const tagline = messages.en.customer.accountBand.tagline;
const bandHeight = () => StyleSheet.flatten(screen.getByTestId('brand-band').props.style).height as number;

describe('FormScreen', () => {
  it('with the brand band: the Sernus logo and tagline above a card holding the title, text and fields', async () => {
    await render(
      <FormScreen band="tall" title="Log in" body="Welcome back.">
        <Text>Fields</Text>
      </FormScreen>,
    );
    expect(screen.getByRole('image', { name: messages.en.common.appName })).toBeOnTheScreen();
    expect(screen.getByText(tagline)).toBeOnTheScreen();
    expect(screen.getByTestId('form-card')).toContainElement(screen.getByText('Log in'));
    expect(screen.getByTestId('form-card')).toContainElement(screen.getByText('Fields'));
  });

  it('draws a taller band for Log in than for the other account screens', async () => {
    await render(<FormScreen band="tall" title="Log in" body="Welcome back.">{null}</FormScreen>);
    const tall = bandHeight();
    screen.unmount();
    await render(<FormScreen band="regular" title="Create your account" body="Book services.">{null}</FormScreen>);
    expect(tall).toBeGreaterThan(bandHeight());
  });

  it('without a band (account settings forms): no logo, tagline or card', async () => {
    await render(<FormScreen title="Change password" body="Pick a new one.">{null}</FormScreen>);
    expect(screen.queryByText(tagline)).toBeNull();
    expect(screen.queryByTestId('form-card')).toBeNull();
  });
});
