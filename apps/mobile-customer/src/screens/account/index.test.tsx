import { apiError, mockApi } from '@sernus/api-mocks';
import { messages } from '@sernus/i18n';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';

import { tokens } from '@/utils/session';
import { createTestWrapper } from '@/utils/test-providers';
import { aProfile } from '@/utils/test-profile';
import { router } from '@/utils/test-router';
import { server } from '@/utils/test-server';

import { AccountScreen } from './index';

jest.mock('expo-router', () => jest.requireActual<typeof import('@/utils/test-router')>('@/utils/test-router').expoRouter);

const copy = messages.en.customer.account;

const signedIn = async (profile = aProfile()) => {
  await tokens.write({ accessToken: 'a1', refreshToken: 'r1' });
  server.use(mockApi.get('/user', profile));
};
const sheet = () => within(screen.getByTestId('bottom-sheet'));

afterEach(() => tokens.clear());

describe('AccountScreen', () => {
  it('shows the name, phone and email, with Save changes off until something changes', async () => {
    await signedIn();
    await render(<AccountScreen />, { wrapper: createTestWrapper() });

    expect(await screen.findByDisplayValue('Tara Anindya')).toBeOnTheScreen();
    expect(screen.getByDisplayValue('812 9876 5432')).toBeOnTheScreen();
    expect(screen.getByDisplayValue('tara.anindya@gmail.com')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: copy.save })).toBeDisabled();
  });

  it('saves a new name without asking for the password', async () => {
    await signedIn();
    const sent = jest.fn();
    server.use(
      mockApi.patch('/user', async ({ body }) => {
        sent(await body());
        return aProfile({ name: 'Tara A.' });
      }),
    );
    await render(<AccountScreen />, { wrapper: createTestWrapper() });

    await fireEvent.changeText(await screen.findByLabelText(copy.nameLabel), '  Tara A. ');
    await fireEvent.press(screen.getByRole('button', { name: copy.save }));

    expect(await screen.findByRole('alert', { name: copy.saved })).toBeOnTheScreen();
    expect(sent).toHaveBeenCalledWith({ name: 'Tara A.' });
  });

  it('asks for a name', async () => {
    await signedIn();
    await render(<AccountScreen />, { wrapper: createTestWrapper() });

    await fireEvent.changeText(await screen.findByLabelText(copy.nameLabel), ' ');
    await fireEvent.press(screen.getByRole('button', { name: copy.save }));

    expect(await screen.findByText(copy.nameRequired)).toBeOnTheScreen();
  });

  it('changes the email after the password, and says where the link went', async () => {
    await signedIn();
    const sent = jest.fn();
    server.use(
      mockApi.post('/user/email', async ({ body }) => {
        sent(await body());
        return new Response(null, { status: 202 });
      }),
    );
    await render(<AccountScreen />, { wrapper: createTestWrapper() });

    await fireEvent.changeText(await screen.findByLabelText(copy.emailLabel), 'tara@new.example');
    await fireEvent.press(screen.getByRole('button', { name: copy.save }));
    await fireEvent.press(sheet().getByRole('button', { name: copy.passwordSheet.confirm }));
    expect(await screen.findByText(copy.passwordRequired)).toBeOnTheScreen();

    await fireEvent.changeText(sheet().getByLabelText(copy.currentPasswordLabel), 'rahasia123');
    await fireEvent.press(sheet().getByRole('button', { name: copy.passwordSheet.confirm }));

    expect(await screen.findByRole('alert', { name: 'We sent a link to tara@new.example. Open it to start using this email.' })).toBeOnTheScreen();
    expect(sent).toHaveBeenCalledWith({ email: 'tara@new.example', password: 'rahasia123' });
  });

  it('says when the password is wrong, and when a link was sent less than a minute ago', async () => {
    await signedIn();
    server.use(mockApi.post('/user/email', () => apiError(422, 'WRONG_PASSWORD', { details: { attemptsLeft: 4 } })));
    await render(<AccountScreen />, { wrapper: createTestWrapper() });

    await fireEvent.changeText(await screen.findByLabelText(copy.emailLabel), 'tara@new.example');
    await fireEvent.press(screen.getByRole('button', { name: copy.save }));
    await fireEvent.changeText(sheet().getByLabelText(copy.currentPasswordLabel), 'salah');
    await fireEvent.press(sheet().getByRole('button', { name: copy.passwordSheet.confirm }));
    expect(await screen.findByText(copy.wrongPassword)).toBeOnTheScreen();

    server.use(mockApi.post('/user/email', () => apiError(422, 'EMAIL_RESEND_TOO_SOON')));
    await fireEvent.changeText(sheet().getByLabelText(copy.currentPasswordLabel), 'rahasia123');
    await fireEvent.press(sheet().getByRole('button', { name: copy.passwordSheet.confirm }));
    expect(await screen.findByRole('alert', { name: copy.emailTooSoon })).toBeOnTheScreen();
  });

  it('saves a new name and a new email together', async () => {
    await signedIn();
    const named = jest.fn();
    server.use(
      mockApi.patch('/user', async ({ body }) => {
        named(await body());
        return aProfile({ name: 'Tara A.' });
      }),
      mockApi.post('/user/email', () => new Response(null, { status: 202 })),
    );
    await render(<AccountScreen />, { wrapper: createTestWrapper() });

    await fireEvent.changeText(await screen.findByLabelText(copy.nameLabel), 'Tara A.');
    await fireEvent.changeText(screen.getByLabelText(copy.emailLabel), 'tara@new.example');
    await fireEvent.press(screen.getByRole('button', { name: copy.save }));
    await fireEvent.changeText(sheet().getByLabelText(copy.currentPasswordLabel), 'rahasia123');
    await fireEvent.press(sheet().getByRole('button', { name: copy.passwordSheet.confirm }));

    await waitFor(() => expect(named).toHaveBeenCalledWith({ name: 'Tara A.' }));
    expect(await screen.findByRole('alert', { name: 'We sent a link to tara@new.example. Open it to start using this email.' })).toBeOnTheScreen();
  });

  it('shows the email waiting for its link, and which one stays in use', async () => {
    await signedIn(aProfile({ pendingEmail: 'tara@new.example' }));
    await render(<AccountScreen />, { wrapper: createTestWrapper() });

    expect(await screen.findByDisplayValue('tara@new.example')).toBeOnTheScreen();
    expect(screen.getByText('Waiting for you to open the link. Until then, tara.anindya@gmail.com stays in use.')).toBeOnTheScreen();
  });

  it('opens Change phone number and Change password', async () => {
    await signedIn();
    await render(<AccountScreen />, { wrapper: createTestWrapper() });

    await fireEvent.press(await screen.findByRole('link', { name: copy.changePhone }));
    expect(router.push).toHaveBeenCalledWith('/change-phone');
    await fireEvent.press(screen.getByRole('link', { name: copy.changePassword }));
    expect(router.push).toHaveBeenCalledWith('/change-password');
  });
});
