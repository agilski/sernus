import { apiError, mockApi, type ApiBody } from '@sernus/api-mocks';
import { useAuth } from '@sernus/mobile-core';
import { act, renderHook, waitFor } from '@testing-library/react-native';

import { tokens } from '@/utils/session';
import { createTestWrapper } from '@/utils/test-providers';
import { server } from '@/utils/test-server';

import { useResendCode, useSignUp, useVerifyPhone } from './use-sign-up';

const verificationToken = 'v'.repeat(40);
const sent: ApiBody<'/auth/phone-verification/resend', 'post'> = {
  channel: 'whatsapp',
  expiresAt: '2026-12-25T10:10:00.000Z',
  resendAvailableAt: '2026-12-25T10:01:00.000Z',
};
const form = { name: 'Ayu Lestari', phone: '081234567890', email: 'ayu@example.com', password: 'rahasia123', acceptTerms: true as const };

afterEach(() => tokens.clear());

const renderFlow = async () => {
  const { result } = await renderHook(() => ({ signUp: useSignUp(), verify: useVerifyPhone(), resend: useResendCode(), auth: useAuth() }), {
    wrapper: createTestWrapper(),
  });
  await waitFor(() => expect(result.current.auth.status).toBe('signedOut'));
  return result;
};

describe('useSignUp', () => {
  it('creates the account in English and returns the attempt with where the code went', async () => {
    const body = jest.fn();
    server.use(
      mockApi.post(
        '/auth/customer/sign-up',
        async (info) => {
          body(await info.body());
          return { verificationToken, verification: sent };
        },
        { status: 201 },
      ),
    );
    const result = await renderFlow();

    let attempt: unknown;
    await act(async () => {
      attempt = await result.current.signUp.mutateAsync(form);
    });

    expect(body).toHaveBeenCalledWith({ ...form, locale: 'en' });
    expect(attempt).toEqual({ verificationToken, verification: sent });
    expect(result.current.auth.status).toBe('signedOut');
  });

  it('passes on a phone that already has an account', async () => {
    server.use(mockApi.post('/auth/customer/sign-up', () => apiError(409, 'PHONE_TAKEN')));
    const result = await renderFlow();

    await act(() => result.current.signUp.mutateAsync(form).catch(() => {}));

    await waitFor(() => expect(result.current.signUp.error).toMatchObject({ code: 'PHONE_TAKEN' }));
  });
});

describe('useVerifyPhone', () => {
  it('verifies the code and logs the phone in', async () => {
    const body = jest.fn();
    server.use(
      mockApi.post('/auth/phone-verification/verify', async (info) => {
        body(await info.body());
        return {
          userId: 'u1',
          accessToken: 'access-1',
          accessTokenExpiresAt: '2026-12-25T10:15:00.000Z',
          refreshToken: 'refresh-1',
          refreshTokenExpiresAt: '2027-01-24T10:00:00.000Z',
          phoneVerifiedAt: '2026-12-25T10:00:00.000Z',
        };
      }),
    );
    const result = await renderFlow();

    await act(() => result.current.verify.mutateAsync({ verificationToken, code: '123456' }));

    expect(body).toHaveBeenCalledWith({ verificationToken, code: '123456' });
    expect(result.current.auth.status).toBe('signedIn');
    await expect(tokens.read()).resolves.toEqual({ accessToken: 'access-1', refreshToken: 'refresh-1' });
  });

  it('stays logged out on a wrong code', async () => {
    server.use(mockApi.post('/auth/phone-verification/verify', () => apiError(422, 'VERIFICATION_CODE_INVALID')));
    const result = await renderFlow();

    await act(() => result.current.verify.mutateAsync({ verificationToken, code: '000000' }).catch(() => {}));

    await waitFor(() => expect(result.current.verify.error).toMatchObject({ code: 'VERIFICATION_CODE_INVALID' }));
    expect(result.current.auth.status).toBe('signedOut');
  });
});

describe('useResendCode', () => {
  it('asks for a new code by SMS and returns where it went', async () => {
    const body = jest.fn();
    server.use(
      mockApi.post('/auth/phone-verification/resend', async (info) => {
        body(await info.body());
        return { ...sent, channel: 'sms' as const };
      }),
    );
    const result = await renderFlow();

    let next: unknown;
    await act(async () => {
      next = await result.current.resend.mutateAsync({ verificationToken, channel: 'sms' });
    });

    expect(body).toHaveBeenCalledWith({ verificationToken, channel: 'sms' });
    expect(next).toEqual({ ...sent, channel: 'sms' });
  });
});
