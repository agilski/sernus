import { apiError, mockApi } from '@sernus/api-mocks';
import { messages } from '@sernus/i18n';
import { fireEvent, render, screen } from '@testing-library/react-native';

import { tokens } from '@/utils/session';
import { createTestWrapper } from '@/utils/test-providers';
import { server } from '@/utils/test-server';

import { ChangePasswordScreen } from './index';

jest.mock('expo-router', () => jest.requireActual<typeof import('@/utils/test-router')>('@/utils/test-router').expoRouter);

const copy = messages.en.customer.account;
const reset = messages.en.common.auth.reset;

beforeEach(() => tokens.write({ accessToken: 'a1', refreshToken: 'r1' }));
afterEach(() => tokens.clear());

const fill = async (current: string, next: string, again = next) => {
  await fireEvent.changeText(screen.getByLabelText(copy.currentPasswordLabel), current);
  await fireEvent.changeText(screen.getByLabelText(reset.newPasswordLabel), next);
  await fireEvent.changeText(screen.getByLabelText(reset.confirmLabel), again);
  await fireEvent.press(screen.getByRole('button', { name: copy.changePassword }));
};

describe('ChangePasswordScreen', () => {
  it('keeps the plain settings form, without the account brand band', async () => {
    await render(<ChangePasswordScreen />, { wrapper: createTestWrapper() });
    expect(screen.queryByText(messages.en.customer.accountBand.tagline)).toBeNull();
  });
  it('checks the fields before sending', async () => {
    await render(<ChangePasswordScreen />, { wrapper: createTestWrapper() });

    await fill('', 'short', 'shorter');

    expect(await screen.findByText(copy.passwordRequired)).toBeOnTheScreen();
    expect(screen.getByText(reset.passwordShort)).toBeOnTheScreen();
    expect(screen.getByText(reset.mismatch)).toBeOnTheScreen();
  });

  it('sends nothing while the new passwords don’t match', async () => {
    const sent = jest.fn();
    server.use(mockApi.post('/user/password', () => (sent(), new Response(null, { status: 204 }))));
    await render(<ChangePasswordScreen />, { wrapper: createTestWrapper() });

    await fill('rahasia123', 'lebihaman456', 'lebihaman457');

    expect(await screen.findByText(reset.mismatch)).toBeOnTheScreen();
    expect(sent).not.toHaveBeenCalled();
  });

  it('changes the password and says other devices were logged out', async () => {
    const sent = jest.fn();
    server.use(
      mockApi.post('/user/password', async ({ body }) => {
        sent(await body());
        return new Response(null, { status: 204 });
      }),
    );
    await render(<ChangePasswordScreen />, { wrapper: createTestWrapper() });

    await fill('rahasia123', 'lebihaman456');

    expect(await screen.findByRole('alert', { name: copy.password.changed })).toBeOnTheScreen();
    expect(sent).toHaveBeenCalledWith({ currentPassword: 'rahasia123', newPassword: 'lebihaman456' });
    expect(screen.getByLabelText(copy.currentPasswordLabel).props.value).toBe('');
  });

  it('says when the current password is wrong', async () => {
    server.use(mockApi.post('/user/password', () => apiError(422, 'WRONG_PASSWORD', { details: { attemptsLeft: 4 } })));
    await render(<ChangePasswordScreen />, { wrapper: createTestWrapper() });

    await fill('salah', 'lebihaman456');

    expect(await screen.findByText(copy.wrongPassword)).toBeOnTheScreen();
  });
});
