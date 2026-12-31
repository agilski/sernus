import { apiError, mockApi, networkError } from '@sernus/api-mocks';
import { messages } from '@sernus/i18n';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { tokens } from '@/utils/session';
import { createTestWrapper } from '@/utils/test-providers';
import { router } from '@/utils/test-router';
import { server } from '@/utils/test-server';

import { LogInScreen } from './index';

jest.mock('expo-router', () => jest.requireActual<typeof import('@/utils/test-router')>('@/utils/test-router').expoRouter);

const copy = messages.en.common.auth;
const session = {
  userId: 'u1',
  accessToken: 'access-1',
  accessTokenExpiresAt: '2026-12-25T10:15:00.000Z',
  refreshToken: 'refresh-1',
  refreshTokenExpiresAt: '2027-01-24T10:00:00.000Z',
};

afterEach(() => tokens.clear());

const fillIn = async (phone: string, password: string) => {
  await fireEvent.changeText(screen.getByLabelText(copy.phoneLabel), phone);
  await fireEvent.changeText(screen.getByLabelText(copy.passwordLabel), password);
  await fireEvent.press(screen.getByRole('button', { name: copy.logIn.submit }));
};

describe('LogInScreen', () => {
  it('shows the account brand band (C08)', async () => {
    await render(<LogInScreen />, { wrapper: createTestWrapper() });
    expect(screen.getByText(messages.en.customer.accountBand.tagline)).toBeOnTheScreen();
  });
  it('logs in with the number typed after +62 and the password', async () => {
    const sent = jest.fn();
    server.use(
      mockApi.post('/auth/customer/log-in', async ({ body }) => {
        sent(await body());
        return session;
      }),
    );
    await render(<LogInScreen />, { wrapper: createTestWrapper() });

    expect(screen.getByRole('header', { name: copy.logIn.title })).toBeOnTheScreen();
    expect(screen.getByText(copy.phonePrefix)).toBeOnTheScreen();
    await fillIn('812 9876 5432', 'rahasia123');

    await waitFor(() => expect(sent).toHaveBeenCalledWith({ phone: '+6281298765432', password: 'rahasia123' }));
    await waitFor(async () => expect(await tokens.read()).toEqual({ accessToken: 'access-1', refreshToken: 'refresh-1' }));
  });

  it('says a wrong phone or password without a tries-left count', async () => {
    server.use(mockApi.post('/auth/customer/log-in', () => apiError(401, 'INVALID_CREDENTIALS')));
    await render(<LogInScreen />, { wrapper: createTestWrapper() });

    await fillIn('812 9876 5432', 'salah');

    expect(await screen.findByRole('alert', { name: copy.logIn.invalidCredentials })).toBeOnTheScreen();
    expect(await tokens.read()).toBeNull();
  });

  it('says when log in is paused and until what time', async () => {
    server.use(mockApi.post('/auth/customer/log-in', () => apiError(422, 'LOG_IN_LOCKED', { details: { retryAt: '2026-12-25T03:15:00.000Z' } })));
    await render(<LogInScreen />, { wrapper: createTestWrapper() });

    await fillIn('812 9876 5432', 'salah');

    expect(await screen.findByRole('alert', { name: /Log in is paused after 5 wrong passwords\. Try again at \d{1,2}[.:]\d{2}/ })).toBeOnTheScreen();
  });

  it('checks the number and password before asking the API', async () => {
    const asked = jest.fn();
    server.use(mockApi.post('/auth/customer/log-in', () => (asked(), session)));
    await render(<LogInScreen />, { wrapper: createTestWrapper() });

    await fillIn('21 555', '');

    expect(screen.getByText(copy.phoneInvalid)).toBeOnTheScreen();
    expect(screen.getByText(copy.logIn.passwordRequired)).toBeOnTheScreen();
    expect(asked).not.toHaveBeenCalled();
  });

  it('does not ask the API with a number that is not an Indonesian mobile', async () => {
    const asked = jest.fn();
    server.use(mockApi.post('/auth/customer/log-in', () => (asked(), session)));
    await render(<LogInScreen />, { wrapper: createTestWrapper() });

    await fillIn('21 555 1234', 'rahasia123');

    expect(screen.getByText(copy.phoneInvalid)).toBeOnTheScreen();
    expect(asked).not.toHaveBeenCalled();
  });

  it('says so when there is no connection', async () => {
    server.use(mockApi.post('/auth/customer/log-in', () => networkError()));
    await render(<LogInScreen />, { wrapper: createTestWrapper() });

    await fillIn('812 9876 5432', 'rahasia123');

    expect(await screen.findByRole('alert', { name: copy.offline })).toBeOnTheScreen();
  });

  it('switches to Create account and goes back', async () => {
    await render(<LogInScreen />, { wrapper: createTestWrapper() });

    await fireEvent.press(screen.getByRole('link', { name: copy.logIn.createAccount }));
    expect(router.replace).toHaveBeenCalledWith('/sign-up');
    await fireEvent.press(screen.getByRole('button', { name: copy.back }));
    expect(router.back).toHaveBeenCalled();
  });
});

describe('LogInScreen → Forgot password', () => {
  it('opens Forgot password', async () => {
    await render(<LogInScreen />, { wrapper: createTestWrapper() });

    await fireEvent.press(screen.getByRole('link', { name: copy.logIn.forgotPassword }));

    expect(router.push).toHaveBeenCalledWith('/forgot-password');
  });
});
