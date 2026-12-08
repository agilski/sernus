import { render, screen } from '@testing-library/react-native';

import { signInCopy } from './copy';
import { SignInScreen } from './index';

describe('SignInScreen', () => {
  it('asks the customer to sign in with phone number and password', async () => {
    await render(<SignInScreen />);

    expect(screen.getByText(signInCopy.title)).toBeOnTheScreen();
    expect(screen.getByText(signInCopy.body)).toBeOnTheScreen();
  });
});
