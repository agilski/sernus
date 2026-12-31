import { apiError, mockApi, networkError } from '@sernus/api-mocks';
import { messages } from '@sernus/i18n';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { Platform } from 'react-native';

import { createTestWrapper } from '@/utils/test-providers';
import { router } from '@/utils/test-router';
import { server } from '@/utils/test-server';

import { ForgotPasswordScreen } from './index';

jest.mock('expo-router', () => jest.requireActual<typeof import('@/utils/test-router')>('@/utils/test-router').expoRouter);
const mockStartActivity = jest.fn(async () => ({}));
jest.mock('expo-intent-launcher', () => ({ startActivityAsync: (...args: unknown[]) => mockStartActivity(...(args as [])) }));

const copy = messages.en.common.auth.reset;

const accepted = (sent?: jest.Mock) =>
  mockApi.post('/auth/customer/forgot-password', async ({ body }) => {
    sent?.(await body());
    return new Response(null, { status: 202 });
  });

const ask = async (email: string) => {
  await fireEvent.changeText(screen.getByLabelText(copy.emailLabel), email);
  await fireEvent.press(screen.getByRole('button', { name: copy.submit }));
};

describe('ForgotPasswordScreen', () => {
  it('shows the account brand band (C08)', async () => {
    await render(<ForgotPasswordScreen />, { wrapper: createTestWrapper() });
    expect(screen.getByText(messages.en.customer.accountBand.tagline)).toBeOnTheScreen();
  });
  it('sends a reset link to the email, then says to check it with the email masked', async () => {
    const sent = jest.fn();
    server.use(accepted(sent));
    await render(<ForgotPasswordScreen />, { wrapper: createTestWrapper() });

    expect(screen.getByRole('header', { name: copy.title })).toBeOnTheScreen();
    await ask('tara.anindya@gmail.com');

    expect(await screen.findByRole('header', { name: copy.sentTitle })).toBeOnTheScreen();
    expect(sent).toHaveBeenCalledWith({ email: 'tara.anindya@gmail.com' });
    expect(screen.getByText(copy.sentBody.replace('{email}', 't••••••••••a@gmail.com'))).toBeOnTheScreen();
  });

  it('does not ask the API with an email that is not valid', async () => {
    const sent = jest.fn();
    server.use(accepted(sent));
    await render(<ForgotPasswordScreen />, { wrapper: createTestWrapper() });

    await ask('tara@');

    expect(await screen.findByText(copy.emailInvalid)).toBeOnTheScreen();
    expect(sent).not.toHaveBeenCalled();
  });

  it('says so when offline, and stays on the form', async () => {
    server.use(mockApi.post('/auth/customer/forgot-password', () => networkError()));
    await render(<ForgotPasswordScreen />, { wrapper: createTestWrapper() });

    await ask('tara@example.com');

    expect(await screen.findByRole('alert', { name: messages.en.common.auth.offline })).toBeOnTheScreen();
    expect(screen.getByRole('header', { name: copy.title })).toBeOnTheScreen();
  });

  it('says to wait after too many tries', async () => {
    server.use(mockApi.post('/auth/customer/forgot-password', () => apiError(429, 'RATE_LIMITED')));
    await render(<ForgotPasswordScreen />, { wrapper: createTestWrapper() });

    await ask('tara@example.com');

    expect(await screen.findByRole('alert', { name: copy.tooMany })).toBeOnTheScreen();
  });

  it('resends the link and says only the newest one works', async () => {
    const sent = jest.fn();
    server.use(accepted(sent));
    await render(<ForgotPasswordScreen />, { wrapper: createTestWrapper() });
    await ask('tara@example.com');
    await screen.findByRole('header', { name: copy.sentTitle });

    await fireEvent.press(screen.getByRole('link', { name: copy.resend }));

    expect(await screen.findByRole('alert', { name: copy.resent })).toBeOnTheScreen();
    expect(sent).toHaveBeenCalledTimes(2);
  });

  it('opens the email app on Android', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    server.use(accepted());
    await render(<ForgotPasswordScreen />, { wrapper: createTestWrapper() });
    await ask('tara@example.com');
    await screen.findByRole('header', { name: copy.sentTitle });

    await fireEvent.press(screen.getByRole('button', { name: copy.openEmail }));

    await waitFor(() =>
      expect(mockStartActivity).toHaveBeenCalledWith('android.intent.action.MAIN', expect.objectContaining({ category: 'android.intent.category.APP_EMAIL' })),
    );
  });

  it('goes back to the email form from Check your email, and leaves from the form', async () => {
    server.use(accepted());
    await render(<ForgotPasswordScreen />, { wrapper: createTestWrapper() });
    await ask('tara@example.com');
    await screen.findByRole('header', { name: copy.sentTitle });

    await fireEvent.press(screen.getByLabelText(messages.en.common.auth.back));
    expect(screen.getByRole('header', { name: copy.title })).toBeOnTheScreen();
    expect(router.back).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByLabelText(messages.en.common.auth.back));
    expect(router.back).toHaveBeenCalled();
  });
});
