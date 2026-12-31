import { apiError, mockApi, networkError } from '@sernus/api-mocks';
import { messages } from '@sernus/i18n';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { tokens } from '@/utils/session';
import { createTestWrapper } from '@/utils/test-providers';
import { router } from '@/utils/test-router';
import { server } from '@/utils/test-server';

import { ResetPasswordScreen } from './index';

jest.mock('expo-router', () => jest.requireActual<typeof import('@/utils/test-router')>('@/utils/test-router').expoRouter);

const copy = messages.en.common.auth.reset;
const token = 't'.repeat(43);
const session = {
  userId: 'u1',
  accessToken: 'access-3',
  accessTokenExpiresAt: '2026-12-25T10:15:00.000Z',
  refreshToken: 'refresh-3',
  refreshTokenExpiresAt: '2027-01-24T10:00:00.000Z',
};

const preview = { userId: 'u1', email: 't***@gmail.com' };
const me = { userId: 'u1', kind: 'customer' as const, name: 'Ayu', phone: '+6281100000000', email: 'ayu@example.com', emailConfirmed: true, pendingEmail: null, locale: 'en' as const, ban: null, warnings: [] };

beforeEach(() => server.use(mockApi.post('/auth/reset-password/preview', preview)));
afterEach(() => tokens.clear());

const save = async (password: string, confirm = password) => {
  await fireEvent.changeText(screen.getByLabelText(copy.newPasswordLabel), password);
  await fireEvent.changeText(screen.getByLabelText(copy.confirmLabel), confirm);
  await fireEvent.press(screen.getByRole('button', { name: copy.save }));
};

describe('ResetPasswordScreen', () => {
  it('shows the account brand band (C08)', async () => {
    await render(<ResetPasswordScreen token={token} />, { wrapper: createTestWrapper() });
    expect(await screen.findByText(messages.en.customer.accountBand.tagline)).toBeOnTheScreen();
  });
  it('saves the new password with the link’s token, logs in and opens Home', async () => {
    const sent = jest.fn();
    server.use(
      mockApi.post('/auth/reset-password', async ({ body }) => {
        sent(await body());
        return session;
      }),
    );
    await render(<ResetPasswordScreen token={token} />, { wrapper: createTestWrapper() });

    expect(screen.getByRole('header', { name: copy.newTitle })).toBeOnTheScreen();
    await screen.findByLabelText(copy.newPasswordLabel);
    expect(await screen.findByText(copy.newBodyFor.replace('{email}', 't***@gmail.com'))).toBeOnTheScreen();
    await save('brand-new-pass');

    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/home'));
    expect(sent).toHaveBeenCalledWith({ token, password: 'brand-new-pass' });
    expect(await tokens.read()).toEqual({ accessToken: 'access-3', refreshToken: 'refresh-3' });
  });

  it('asks for 8 characters and matching passwords before sending', async () => {
    const sent = jest.fn();
    server.use(mockApi.post('/auth/reset-password', async ({ body }) => (sent(await body()), session)));
    await render(<ResetPasswordScreen token={token} />, { wrapper: createTestWrapper() });
    await screen.findByLabelText(copy.newPasswordLabel);

    await save('short');
    expect(await screen.findByText(copy.passwordShort)).toBeOnTheScreen();

    await save('brand-new-pass', 'brand-new-pas');
    expect(await screen.findByText(copy.mismatch)).toBeOnTheScreen();
    expect(sent).not.toHaveBeenCalled();
  });

  it('says a used or old link has expired and offers a new one', async () => {
    server.use(mockApi.post('/auth/reset-password', () => apiError(401, 'EMAIL_LINK_EXPIRED')));
    await render(<ResetPasswordScreen token={token} />, { wrapper: createTestWrapper() });
    await screen.findByLabelText(copy.newPasswordLabel);

    await save('brand-new-pass');

    expect(await screen.findByRole('alert', { name: copy.linkExpired })).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: copy.newLink }));
    expect(router.replace).toHaveBeenCalledWith('/forgot-password');
    expect(await tokens.read()).toBeNull();
  });

  it('without a token from the link, says so and offers a new one instead of the form', async () => {
    await render(<ResetPasswordScreen token={null} />, { wrapper: createTestWrapper() });

    expect(screen.getByRole('alert', { name: copy.linkExpired })).toBeOnTheScreen();
    expect(screen.queryByLabelText(copy.newPasswordLabel)).toBeNull();
    expect(screen.getByRole('button', { name: copy.newLink })).toBeOnTheScreen();
  });

  it('says so when offline', async () => {
    server.use(mockApi.post('/auth/reset-password', () => networkError()));
    await render(<ResetPasswordScreen token={token} />, { wrapper: createTestWrapper() });
    await screen.findByLabelText(copy.newPasswordLabel);

    await save('brand-new-pass');

    expect(await screen.findByRole('alert', { name: messages.en.common.auth.offline })).toBeOnTheScreen();
  });

  it('says a used or old link has expired before any password is typed', async () => {
    server.use(mockApi.post('/auth/reset-password/preview', () => apiError(401, 'EMAIL_LINK_EXPIRED')));
    await render(<ResetPasswordScreen token={token} />, { wrapper: createTestWrapper() });

    expect(await screen.findByRole('alert', { name: copy.linkExpired })).toBeOnTheScreen();
    expect(screen.queryByLabelText(copy.newPasswordLabel)).toBeNull();
  });

  it('warns when another account is logged in on this phone', async () => {
    await tokens.write({ accessToken: 'a1', refreshToken: 'r1' });
    server.use(mockApi.get('/user', { ...me, userId: 'someone-else' }));
    await render(<ResetPasswordScreen token={token} />, { wrapper: createTestWrapper() });

    expect(await screen.findByRole('alert', { name: copy.otherAccount })).toBeOnTheScreen();
  });

  it('does not warn when the link is for the account already logged in', async () => {
    await tokens.write({ accessToken: 'a1', refreshToken: 'r1' });
    const asked = jest.fn();
    server.use(mockApi.get('/user', () => (asked(), me)));
    await render(<ResetPasswordScreen token={token} />, { wrapper: createTestWrapper() });

    await screen.findByLabelText(copy.newPasswordLabel);
    await waitFor(() => expect(asked).toHaveBeenCalled());
    expect(screen.queryByRole('alert', { name: copy.otherAccount })).toBeNull();
  });

  it('says so when the link can’t be checked offline, and tries again', async () => {
    server.use(mockApi.post('/auth/reset-password/preview', () => networkError()));
    await render(<ResetPasswordScreen token={token} />, { wrapper: createTestWrapper() });

    expect(await screen.findByRole('alert', { name: messages.en.common.auth.offline })).toBeOnTheScreen();
    server.use(mockApi.post('/auth/reset-password/preview', preview));
    await fireEvent.press(screen.getByRole('button', { name: copy.tryAgain }));

    expect(await screen.findByLabelText(copy.newPasswordLabel)).toBeOnTheScreen();
  });

  it('while logged in, shows no form until it knows who is logged in', async () => {
    await tokens.write({ accessToken: 'a1', refreshToken: 'r1' });
    server.use(mockApi.get('/user', () => new Promise<never>(() => {})));
    await render(<ResetPasswordScreen token={token} />, { wrapper: createTestWrapper() });

    await waitFor(() => expect(screen.queryByText(copy.newBodyFor.replace('{email}', 't***@gmail.com'))).toBeNull());
    expect(screen.queryByLabelText(copy.newPasswordLabel)).toBeNull();
  });

  it('while logged in, if who is logged in can’t be loaded, offers to try again instead of the form', async () => {
    await tokens.write({ accessToken: 'a1', refreshToken: 'r1' });
    server.use(mockApi.get('/user', () => apiError(500, 'INTERNAL_ERROR')));
    await render(<ResetPasswordScreen token={token} />, { wrapper: createTestWrapper() });

    expect(await screen.findByRole('button', { name: copy.tryAgain })).toBeOnTheScreen();
    expect(screen.queryByLabelText(copy.newPasswordLabel)).toBeNull();
  });
});
