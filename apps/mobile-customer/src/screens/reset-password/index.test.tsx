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

afterEach(() => tokens.clear());

const save = async (password: string, confirm = password) => {
  await fireEvent.changeText(screen.getByLabelText(copy.newPasswordLabel), password);
  await fireEvent.changeText(screen.getByLabelText(copy.confirmLabel), confirm);
  await fireEvent.press(screen.getByRole('button', { name: copy.save }));
};

describe('ResetPasswordScreen', () => {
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
    await save('brand-new-pass');

    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/home'));
    expect(sent).toHaveBeenCalledWith({ token, password: 'brand-new-pass' });
    expect(await tokens.read()).toEqual({ accessToken: 'access-3', refreshToken: 'refresh-3' });
  });

  it('asks for 8 characters and matching passwords before sending', async () => {
    const sent = jest.fn();
    server.use(mockApi.post('/auth/reset-password', async ({ body }) => (sent(await body()), session)));
    await render(<ResetPasswordScreen token={token} />, { wrapper: createTestWrapper() });

    await save('short');
    expect(await screen.findByText(copy.passwordShort)).toBeOnTheScreen();

    await save('brand-new-pass', 'brand-new-pas');
    expect(await screen.findByText(copy.mismatch)).toBeOnTheScreen();
    expect(sent).not.toHaveBeenCalled();
  });

  it('says a used or old link has expired and offers a new one', async () => {
    server.use(mockApi.post('/auth/reset-password', () => apiError(401, 'EMAIL_LINK_EXPIRED')));
    await render(<ResetPasswordScreen token={token} />, { wrapper: createTestWrapper() });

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

    await save('brand-new-pass');

    expect(await screen.findByRole('alert', { name: messages.en.common.auth.offline })).toBeOnTheScreen();
  });
});
