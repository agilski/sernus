import { apiError, mockApi } from '@sernus/api-mocks';
import { messages } from '@sernus/i18n';
import { MutationObserver, onlineManager, type QueryClient, useQueryClient } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';

import { tokens } from '@/utils/session';
import { createTestWrapper } from '@/utils/test-providers';
import { router } from '@/utils/test-router';
import { server } from '@/utils/test-server';

import { ProfileScreen } from './index';

jest.mock('expo-router', () => jest.requireActual<typeof import('@/utils/test-router')>('@/utils/test-router').expoRouter);

const copy = messages.en.customer.profile;
const me = {
  userId: 'u1',
  kind: 'customer' as const,
  name: 'Tara Anindya',
  phone: '+6281298765432',
  email: 'tara.anindya@gmail.com',
  emailConfirmed: true,
  pendingEmail: null as string | null,
  locale: 'en' as const,
  ban: null,
  warnings: [],
};

const loggedIn = async (profile = me) => {
  await tokens.write({ accessToken: 'a1', refreshToken: 'r1' });
  server.use(mockApi.get('/user', profile), mockApi.post('/auth/log-out', () => new Response(null, { status: 204 })));
};

afterEach(async () => {
  onlineManager.setOnline(true);
  await tokens.clear();
});

describe('ProfileScreen, logged out', () => {
  it('offers Log in and Create account, and the language', async () => {
    await render(<ProfileScreen />, { wrapper: createTestWrapper() });

    expect(await screen.findByText(copy.loggedOut.title)).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: copy.loggedOut.logIn }));
    expect(router.push).toHaveBeenCalledWith('/log-in');
    await fireEvent.press(screen.getByRole('button', { name: copy.loggedOut.createAccount }));
    expect(router.push).toHaveBeenCalledWith('/sign-up');
    await fireEvent.press(screen.getByRole('button', { name: `${copy.language}, English` }));
    expect(router.push).toHaveBeenCalledWith('/settings');
  });
});

describe('ProfileScreen, logged in', () => {
  it('shows the name, phone and initials, and opens Account details and Settings', async () => {
    await loggedIn();
    await render(<ProfileScreen />, { wrapper: createTestWrapper() });

    expect(await screen.findByText('Tara Anindya')).toBeOnTheScreen();
    expect(screen.getByText('+62 812 9876 5432')).toBeOnTheScreen();
    expect(screen.getByText('TA', { includeHiddenElements: true })).toBeOnTheScreen();
    expect(screen.queryByText(messages.en.customer.profile.confirmEmail.title)).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: `${copy.settings}, English` }));
    expect(router.push).toHaveBeenCalledWith('/settings');
    await fireEvent.press(screen.getByRole('button', { name: copy.accountDetails }));
    expect(router.push).toHaveBeenCalledWith('/account');
    await fireEvent.press(screen.getByRole('button', { name: copy.savedAddresses }));
    expect(router.push).toHaveBeenCalledWith('/addresses');
    await fireEvent.press(screen.getByRole('button', { name: copy.savedProviders }));
    expect(router.push).toHaveBeenCalledWith('/saved-providers');
  });

  it('asks to confirm the email, and resends the link', async () => {
    await loggedIn({ ...me, emailConfirmed: false });
    const resend = jest.fn();
    server.use(mockApi.post('/auth/email-confirmation/resend', () => (resend(), new Response(null, { status: 202 }))));
    await render(<ProfileScreen />, { wrapper: createTestWrapper() });

    expect(await screen.findByText(copy.confirmEmail.body.replace('{email}', 'tara.anindya@gmail.com'))).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('link', { name: copy.confirmEmail.resend }));

    expect(await screen.findByRole('alert', { name: copy.confirmEmail.resent })).toBeOnTheScreen();
    expect(resend).toHaveBeenCalled();
  });

  it('names the new email while a change waits for its link', async () => {
    await loggedIn({ ...me, emailConfirmed: true, pendingEmail: 'tara@new.example' });
    await render(<ProfileScreen />, { wrapper: createTestWrapper() });

    expect(await screen.findByText(copy.confirmEmail.body.replace('{email}', 'tara@new.example'))).toBeOnTheScreen();
  });

  it('says to wait when asked for a new link too soon', async () => {
    await loggedIn({ ...me, emailConfirmed: false });
    server.use(mockApi.post('/auth/email-confirmation/resend', () => apiError(422, 'EMAIL_RESEND_TOO_SOON')));
    await render(<ProfileScreen />, { wrapper: createTestWrapper() });

    await fireEvent.press(await screen.findByRole('link', { name: copy.confirmEmail.resend }));

    expect(await screen.findByRole('alert', { name: copy.confirmEmail.tooSoon })).toBeOnTheScreen();
  });

  it('logs out after confirming', async () => {
    await loggedIn();
    await render(<ProfileScreen />, { wrapper: createTestWrapper() });

    await fireEvent.press(await screen.findByRole('button', { name: copy.logOut }));
    expect(screen.getByText(copy.logOutSheet.body)).toBeOnTheScreen();
    await fireEvent.press(within(screen.getByTestId('bottom-sheet')).getByRole('button', { name: copy.logOutSheet.confirm }));

    expect(await screen.findByText(copy.loggedOut.title)).toBeOnTheScreen();
    expect(await tokens.read()).toBeNull();
  });

  it('warns that changes not sent yet will be lost', async () => {
    await loggedIn();
    let client: QueryClient | undefined;
    function GrabClient() {
      client = useQueryClient();
      return null;
    }
    await render(
      <>
        <GrabClient />
        <ProfileScreen />
      </>,
      { wrapper: createTestWrapper() },
    );
    await screen.findByText(me.name);
    onlineManager.setOnline(false);
    void new MutationObserver(client!, { mutationFn: async () => 'ok' }).mutate().catch(() => {});

    await fireEvent.press(screen.getByRole('button', { name: copy.logOut }));

    expect(screen.getByText('Log out and lose 1 change?')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: copy.logOutSheet.unsentConfirm })).toBeOnTheScreen();
  });

  it('deletes the account with the password, then shows the logged-out profile', async () => {
    await loggedIn();
    const sent = jest.fn();
    server.use(mockApi.post('/user/delete', async ({ body }) => (sent(await body()), new Response(null, { status: 204 }))));
    await render(<ProfileScreen />, { wrapper: createTestWrapper() });

    await fireEvent.press(await screen.findByRole('button', { name: copy.deleteAccount }));
    await fireEvent.changeText(screen.getByLabelText(copy.deleteSheet.passwordLabel), 'rahasia123');
    await fireEvent.press(within(screen.getByTestId('bottom-sheet')).getByRole('button', { name: copy.deleteSheet.confirm }));

    expect(await screen.findByText(copy.loggedOut.title)).toBeOnTheScreen();
    expect(sent).toHaveBeenCalledWith({ password: 'rahasia123' });
    expect(await tokens.read()).toBeNull();
  });

  it('asks for the password before deleting, and says when it is wrong', async () => {
    await loggedIn();
    server.use(mockApi.post('/user/delete', () => apiError(422, 'WRONG_PASSWORD')));
    await render(<ProfileScreen />, { wrapper: createTestWrapper() });

    await fireEvent.press(await screen.findByRole('button', { name: copy.deleteAccount }));
    await fireEvent.press(within(screen.getByTestId('bottom-sheet')).getByRole('button', { name: copy.deleteSheet.confirm }));
    expect(await screen.findByText(copy.deleteSheet.passwordRequired)).toBeOnTheScreen();

    await fireEvent.changeText(screen.getByLabelText(copy.deleteSheet.passwordLabel), 'salah');
    await fireEvent.press(within(screen.getByTestId('bottom-sheet')).getByRole('button', { name: copy.deleteSheet.confirm }));
    expect(await screen.findByText(copy.deleteSheet.wrongPassword)).toBeOnTheScreen();
    expect(await tokens.read()).not.toBeNull();
  });

  it('explains that an ongoing service blocks deleting', async () => {
    await loggedIn();
    server.use(mockApi.post('/user/delete', () => apiError(422, 'ACCOUNT_DELETION_BLOCKED', { details: { reason: 'ongoing_service' } })));
    await render(<ProfileScreen />, { wrapper: createTestWrapper() });

    await fireEvent.press(await screen.findByRole('button', { name: copy.deleteAccount }));
    await fireEvent.changeText(screen.getByLabelText(copy.deleteSheet.passwordLabel), 'rahasia123');
    await fireEvent.press(within(screen.getByTestId('bottom-sheet')).getByRole('button', { name: copy.deleteSheet.confirm }));

    expect(await screen.findByText(copy.deleteSheet.blockedTitle)).toBeOnTheScreen();
    expect(screen.getByText(copy.deleteSheet.blockedOngoing)).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: messages.en.common.close }));
    await waitFor(() => expect(screen.queryByText(copy.deleteSheet.blockedTitle)).toBeNull());
  });
});
