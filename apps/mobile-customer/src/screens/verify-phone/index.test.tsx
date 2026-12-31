import { apiError, mockApi } from '@sernus/api-mocks';
import { messages } from '@sernus/i18n';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { tokens } from '@/utils/session';
import { signUpAttempt, type SignUpAttempt } from '@/utils/sign-up-attempt';
import { createTestWrapper } from '@/utils/test-providers';
import { router } from '@/utils/test-router';
import { server } from '@/utils/test-server';

import { VerifyPhoneScreen } from './index';

jest.mock('expo-router', () => jest.requireActual<typeof import('@/utils/test-router')>('@/utils/test-router').expoRouter);

const copy = messages.en.common.auth.verify;
const verificationToken = 'v'.repeat(40);
const inSeconds = (s: number) => new Date(Date.now() + s * 1000).toISOString();
const start = (verification: Partial<SignUpAttempt['verification']> = {}) =>
  signUpAttempt.set({
    verificationToken,
    phone: '+6281298765432',
    verification: { channel: 'whatsapp', expiresAt: inSeconds(600), resendAvailableAt: inSeconds(42), ...verification },
  });
const session = {
  userId: 'u1',
  accessToken: 'access-1',
  accessTokenExpiresAt: '2026-12-25T10:15:00.000Z',
  refreshToken: 'refresh-1',
  refreshTokenExpiresAt: '2027-01-24T10:00:00.000Z',
  phoneVerifiedAt: '2026-12-25T10:00:00.000Z',
};

afterEach(async () => {
  signUpAttempt.clear();
  await tokens.clear();
});

const typeCode = (code: string) => fireEvent.changeText(screen.getByLabelText(copy.codeLabel), code);
const verifyButton = () => screen.getByRole('button', { name: copy.submit });

describe('VerifyPhoneScreen', () => {
  it('shows the account brand band (C08)', async () => {
    start();
    await render(<VerifyPhoneScreen />, { wrapper: createTestWrapper() });
    expect(screen.getByText(messages.en.customer.accountBand.tagline)).toBeOnTheScreen();
  });
  it('goes back to sign up when there is no attempt (the app was closed)', async () => {
    await render(<VerifyPhoneScreen />, { wrapper: createTestWrapper() });

    expect(router.replace).toHaveBeenCalledWith('/sign-up');
  });

  it('says where the code went, then verifies six digits and logs in', async () => {
    const sent = jest.fn();
    server.use(
      mockApi.post('/auth/phone-verification/verify', async ({ body }) => {
        sent(await body());
        return session;
      }),
    );
    start();
    await render(<VerifyPhoneScreen />, { wrapper: createTestWrapper() });

    expect(screen.getByText('Enter the 6-digit code we sent by WhatsApp to +62 812 9876 5432.')).toBeOnTheScreen();
    expect(screen.getByText(/^Resend code in 0:4[12]$/)).toBeOnTheScreen();
    expect(verifyButton()).toBeDisabled();
    await typeCode('482913');
    await fireEvent.press(verifyButton());

    await waitFor(() => expect(sent).toHaveBeenCalledWith({ verificationToken, code: '482913' }));
    await waitFor(async () => expect(await tokens.read()).toEqual({ accessToken: 'access-1', refreshToken: 'refresh-1' }));
    expect(signUpAttempt.get()).toBeNull();
  });

  it('says a wrong code is not right and lets the customer try again', async () => {
    server.use(mockApi.post('/auth/phone-verification/verify', () => apiError(422, 'VERIFICATION_CODE_INVALID', { details: { attemptsLeft: 4 } })));
    start();
    await render(<VerifyPhoneScreen />, { wrapper: createTestWrapper() });

    await typeCode('000000');
    await fireEvent.press(verifyButton());

    expect(await screen.findByText(copy.wrongCode)).toBeOnTheScreen();
    expect(verifyButton()).toBeEnabled();
  });

  it('offers a new code when the code has expired', async () => {
    const resent = jest.fn();
    server.use(
      mockApi.post('/auth/phone-verification/verify', () => apiError(422, 'VERIFICATION_CODE_EXPIRED')),
      mockApi.post('/auth/phone-verification/resend', async ({ body }) => {
        resent(await body());
        return { channel: 'whatsapp' as const, expiresAt: inSeconds(600), resendAvailableAt: inSeconds(60) };
      }),
    );
    start({ resendAvailableAt: inSeconds(-1) });
    await render(<VerifyPhoneScreen />, { wrapper: createTestWrapper() });

    await typeCode('482913');
    await fireEvent.press(verifyButton());
    expect(await screen.findByText(copy.expired)).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: copy.sendNewCode }));

    await waitFor(() => expect(resent).toHaveBeenCalledWith({ verificationToken }));
    expect(await screen.findByRole('button', { name: copy.submit })).toBeOnTheScreen();
    expect(screen.queryByText(copy.expired)).toBeNull();
  });

  it('pauses codes after too many wrong ones', async () => {
    server.use(mockApi.post('/auth/phone-verification/verify', () => apiError(422, 'VERIFICATION_LOCKED', { details: { retryAt: inSeconds(900) } })));
    start();
    await render(<VerifyPhoneScreen />, { wrapper: createTestWrapper() });

    await typeCode('111111');
    await fireEvent.press(verifyButton());

    expect(await screen.findByRole('alert', { name: copy.locked })).toBeOnTheScreen();
    expect(verifyButton()).toBeDisabled();
  });

  it('sends the code by SMS when asked, and says so', async () => {
    const resent = jest.fn();
    server.use(
      mockApi.post('/auth/phone-verification/resend', async ({ body }) => {
        resent(await body());
        return { channel: 'sms' as const, expiresAt: inSeconds(600), resendAvailableAt: inSeconds(60) };
      }),
    );
    start();
    await render(<VerifyPhoneScreen />, { wrapper: createTestWrapper() });

    await fireEvent.press(screen.getByRole('link', { name: copy.sendBySms }));

    await waitFor(() => expect(resent).toHaveBeenCalledWith({ verificationToken, channel: 'sms' }));
    expect(await screen.findByText('Enter the 6-digit code we sent by SMS to +62 812 9876 5432.')).toBeOnTheScreen();
    expect(screen.queryByRole('link', { name: copy.sendBySms })).toBeNull();
  });

  it('explains when WhatsApp failed and the code went by SMS instead', async () => {
    start({ channel: 'sms' });
    await render(<VerifyPhoneScreen />, { wrapper: createTestWrapper() });

    expect(screen.getByRole('alert', { name: copy.sentBySmsInstead })).toBeOnTheScreen();
  });

  it('resends the code once the wait is over', async () => {
    const resent = jest.fn();
    server.use(
      mockApi.post('/auth/phone-verification/resend', async ({ body }) => {
        resent(await body());
        return { channel: 'whatsapp' as const, expiresAt: inSeconds(600), resendAvailableAt: inSeconds(60) };
      }),
    );
    start({ resendAvailableAt: inSeconds(-1) });
    await render(<VerifyPhoneScreen />, { wrapper: createTestWrapper() });

    await fireEvent.press(screen.getByRole('link', { name: copy.resend }));

    await waitFor(() => expect(resent).toHaveBeenCalledWith({ verificationToken }));
    expect(await screen.findByText(/^Resend code in [01]:\d{2}$/)).toBeOnTheScreen();
  });

  it('goes back to change the number', async () => {
    start();
    await render(<VerifyPhoneScreen />, { wrapper: createTestWrapper() });

    await fireEvent.press(screen.getByRole('link', { name: copy.changeNumber }));
    expect(router.back).toHaveBeenCalled();
  });
});
