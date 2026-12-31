import { apiError, mockApi } from '@sernus/api-mocks';
import { messages } from '@sernus/i18n';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { tokens } from '@/utils/session';
import { createTestWrapper } from '@/utils/test-providers';
import { aProfile } from '@/utils/test-profile';
import { router } from '@/utils/test-router';
import { server } from '@/utils/test-server';

import { ChangePhoneScreen } from './index';

jest.mock('expo-router', () => jest.requireActual<typeof import('@/utils/test-router')>('@/utils/test-router').expoRouter);

const copy = messages.en.customer.account;
const auth = messages.en.common.auth;
const sent = (resendAvailableAt = new Date(Date.now() - 1000).toISOString()) => ({
  channel: 'whatsapp' as const,
  expiresAt: new Date(Date.now() + 600_000).toISOString(),
  resendAvailableAt,
});

beforeEach(async () => {
  await tokens.write({ accessToken: 'a1', refreshToken: 'r1' });
  server.use(mockApi.get('/user', aProfile()));
});
afterEach(() => tokens.clear());

const fillAndSend = async (phone = '813 1122 3344', password = 'rahasia123') => {
  await fireEvent.changeText(screen.getByLabelText(copy.phone.newLabel), phone);
  await fireEvent.changeText(screen.getByLabelText(copy.currentPasswordLabel), password);
  await fireEvent.press(screen.getByRole('button', { name: copy.phone.submit }));
};

describe('ChangePhoneScreen', () => {
  it('keeps the plain settings form, without the account brand band', async () => {
    await render(<ChangePhoneScreen />, { wrapper: createTestWrapper() });
    expect(screen.queryByText(messages.en.customer.accountBand.tagline)).toBeNull();
  });
  it('says why it asks for the password', async () => {
    await render(<ChangePhoneScreen />, { wrapper: createTestWrapper() });

    expect(screen.getByText('We ask for your password to keep your account safe.')).toBeOnTheScreen();
  });

  it('asks for a mobile number and the password', async () => {
    await render(<ChangePhoneScreen />, { wrapper: createTestWrapper() });

    await fillAndSend('123', '');

    expect(await screen.findByText(auth.phoneInvalid)).toBeOnTheScreen();
    expect(screen.getByText(copy.passwordRequired)).toBeOnTheScreen();
  });

  it('sends a code to the new number, then the right code changes it', async () => {
    const asked = jest.fn();
    const verified = jest.fn();
    server.use(
      mockApi.post('/user/phone', async ({ body }) => {
        asked(await body());
        return sent();
      }),
      mockApi.post('/user/phone/verify', async ({ body }) => {
        verified(await body());
        return { phone: '+6281311223344' };
      }),
    );
    await render(<ChangePhoneScreen />, { wrapper: createTestWrapper() });

    await fillAndSend();
    expect(await screen.findByText('Enter the 6-digit code we sent by WhatsApp to +62 813 1122 3344.')).toBeOnTheScreen();
    expect(asked).toHaveBeenCalledWith({ phone: '+6281311223344', password: 'rahasia123' });

    await fireEvent.changeText(screen.getByLabelText(auth.verify.codeLabel), '123456');
    await fireEvent.press(screen.getByRole('button', { name: auth.verify.submit }));

    expect(await screen.findByRole('alert', { name: 'Your phone number is now +62 813 1122 3344. Other devices were logged out.' })).toBeOnTheScreen();
    expect(verified).toHaveBeenCalledWith({ code: '123456' });
    await fireEvent.press(screen.getByRole('button', { name: messages.en.common.done }));
    expect(router.back).toHaveBeenCalled();
  });

  it('sends a new code with the same number and password', async () => {
    const asked = jest.fn();
    server.use(
      mockApi.post('/user/phone', async ({ body }) => {
        asked(await body());
        return sent();
      }),
    );
    await render(<ChangePhoneScreen />, { wrapper: createTestWrapper() });
    await fillAndSend();

    await fireEvent.press(await screen.findByRole('link', { name: auth.verify.sendBySms }));

    await waitFor(() => expect(asked).toHaveBeenLastCalledWith({ phone: '+6281311223344', password: 'rahasia123', channel: 'sms' }));
  });

  it('says when the number is taken or already yours, or the password is wrong', async () => {
    server.use(mockApi.post('/user/phone', () => apiError(422, 'PHONE_TAKEN')));
    await render(<ChangePhoneScreen />, { wrapper: createTestWrapper() });

    await fillAndSend();
    expect(await screen.findByText(copy.phone.taken)).toBeOnTheScreen();

    server.use(mockApi.post('/user/phone', () => apiError(422, 'PHONE_UNCHANGED')));
    await fillAndSend();
    expect(await screen.findByText(copy.phone.unchanged)).toBeOnTheScreen();

    server.use(mockApi.post('/user/phone', () => apiError(422, 'WRONG_PASSWORD', { details: { attemptsLeft: 4 } })));
    await fillAndSend();
    expect(await screen.findByText(copy.wrongPassword)).toBeOnTheScreen();
  });

  it('explains that a suspended account can’t change its number', async () => {
    server.use(mockApi.post('/user/phone', () => apiError(422, 'CUSTOMER_BANNED')));
    await render(<ChangePhoneScreen />, { wrapper: createTestWrapper() });

    await fillAndSend();

    expect(await screen.findByRole('alert', { name: copy.phone.banned })).toBeOnTheScreen();
  });

  it('says when a code is wrong', async () => {
    server.use(mockApi.post('/user/phone', () => sent()), mockApi.post('/user/phone/verify', () => apiError(422, 'VERIFICATION_CODE_INVALID')));
    await render(<ChangePhoneScreen />, { wrapper: createTestWrapper() });
    await fillAndSend();

    await fireEvent.changeText(await screen.findByLabelText(auth.verify.codeLabel), '000000');
    await fireEvent.press(screen.getByRole('button', { name: auth.verify.submit }));

    expect(await screen.findByText(auth.verify.wrongCode)).toBeOnTheScreen();
  });
});
