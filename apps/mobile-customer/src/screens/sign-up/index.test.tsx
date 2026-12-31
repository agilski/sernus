import { apiError, mockApi } from '@sernus/api-mocks';
import { messages } from '@sernus/i18n';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { signUpAttempt } from '@/utils/sign-up-attempt';
import { createTestWrapper } from '@/utils/test-providers';
import { router } from '@/utils/test-router';
import { server } from '@/utils/test-server';

import { SignUpScreen } from './index';

jest.mock('expo-router', () => jest.requireActual<typeof import('@/utils/test-router')>('@/utils/test-router').expoRouter);

const auth = messages.en.common.auth;
const copy = messages.en.customer.signUp;
const verificationToken = 'v'.repeat(40);
const verification = { channel: 'whatsapp' as const, expiresAt: '2026-12-25T10:10:00.000Z', resendAvailableAt: '2026-12-25T10:01:00.000Z' };

afterEach(() => signUpAttempt.clear());

const fillIn = async ({ name = 'Tara Anindya', phone = '812 9876 5432', email = 'tara@example.com', password = 'rahasia123', terms = true } = {}) => {
  await fireEvent.changeText(screen.getByLabelText(copy.nameLabel), name);
  await fireEvent.changeText(screen.getByLabelText(auth.phoneLabel), phone);
  await fireEvent.changeText(screen.getByLabelText(copy.emailLabel), email);
  await fireEvent.changeText(screen.getByLabelText(auth.passwordLabel), password);
  if (terms) await fireEvent.press(screen.getByRole('checkbox', { name: copy.terms }));
  await fireEvent.press(screen.getByRole('button', { name: copy.submit }));
};

describe('SignUpScreen', () => {
  it('shows the account brand band (C08)', async () => {
    await render(<SignUpScreen />, { wrapper: createTestWrapper() });
    expect(screen.getByText(messages.en.customer.accountBand.tagline)).toBeOnTheScreen();
  });
  it('creates the account and opens Verify with the attempt kept in memory', async () => {
    const sent = jest.fn();
    server.use(
      mockApi.post(
        '/auth/customer/sign-up',
        async ({ body }) => {
          sent(await body());
          return { verificationToken, verification };
        },
        { status: 201 },
      ),
    );
    await render(<SignUpScreen />, { wrapper: createTestWrapper() });

    expect(screen.getByText(copy.phoneHelper)).toBeOnTheScreen();
    await fillIn();

    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/verify-phone'));
    expect(sent).toHaveBeenCalledWith({
      name: 'Tara Anindya',
      phone: '+6281298765432',
      email: 'tara@example.com',
      password: 'rahasia123',
      acceptTerms: true,
      locale: 'en',
    });
    expect(signUpAttempt.get()).toEqual({ verificationToken, phone: '+6281298765432', verification });
  });

  it('shows what to fix under each field before asking the API', async () => {
    const asked = jest.fn();
    server.use(mockApi.post('/auth/customer/sign-up', () => (asked(), { verificationToken, verification })));
    await render(<SignUpScreen />, { wrapper: createTestWrapper() });

    await fillIn({ name: ' ', phone: '21 555', email: 'tara@gmail', password: 'pendek', terms: false });

    expect(screen.getByText(copy.nameRequired)).toBeOnTheScreen();
    expect(screen.getByText(auth.phoneInvalid)).toBeOnTheScreen();
    expect(screen.getByText(copy.emailInvalid)).toBeOnTheScreen();
    expect(screen.getByText(copy.passwordShort)).toBeOnTheScreen();
    expect(screen.getByText(copy.termsRequired)).toBeOnTheScreen();
    expect(asked).not.toHaveBeenCalled();
  });

  it('says under the phone that the number already has an account', async () => {
    server.use(mockApi.post('/auth/customer/sign-up', () => apiError(409, 'PHONE_TAKEN')));
    await render(<SignUpScreen />, { wrapper: createTestWrapper() });

    await fillIn();

    expect(await screen.findByText(copy.phoneTaken)).toBeOnTheScreen();
    expect(router.push).not.toHaveBeenCalled();
  });

  it('shows a banner when the code could not be sent', async () => {
    server.use(mockApi.post('/auth/customer/sign-up', () => apiError(422, 'VERIFICATION_SEND_FAILED')));
    await render(<SignUpScreen />, { wrapper: createTestWrapper() });

    await fillIn();

    expect(await screen.findByRole('alert', { name: auth.verify.sendFailed })).toBeOnTheScreen();
  });

  it('switches to Log in', async () => {
    await render(<SignUpScreen />, { wrapper: createTestWrapper() });

    await fireEvent.press(screen.getByRole('link', { name: copy.logIn }));
    expect(router.replace).toHaveBeenCalledWith('/log-in');
  });
});
