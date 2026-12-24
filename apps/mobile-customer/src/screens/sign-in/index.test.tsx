import { messages } from '@sernus/i18n';
import { render, screen } from '@testing-library/react-native';

import { SignInScreen } from './index';

describe('SignInScreen', () => {
  it('asks the customer to sign in with phone number and password', async () => {
    await render(<SignInScreen />);

    expect(screen.getByText(messages.en.common.appName)).toBeOnTheScreen();
    expect(screen.getByText(messages.en.common.auth.signInBody)).toBeOnTheScreen();
  });
});
