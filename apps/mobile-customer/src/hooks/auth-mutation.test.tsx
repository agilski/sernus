import { mockApi, networkError } from '@sernus/api-mocks';
import { onlineManager, useQueryClient } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react-native';

import { createTestWrapper } from '@/utils/test-providers';
import { server } from '@/utils/test-server';

import { useChangeEmail, useChangePassword, useConfirmPhoneChange, useDeleteAccount, useRequestPhoneChange } from './use-account';
import { useLogIn } from './use-log-in';
import { useForgotPassword, useResetPassword } from './use-password-reset';
import { useResendCode, useSignUp, useVerifyPhone } from './use-sign-up';

// A password, sign-up token or code must never wait in the offline outbox to be sent later: offline,
// these fail at once (the screen says there's no connection) and nothing is paused or kept.
afterEach(() => onlineManager.setOnline(true));

const token = 'v'.repeat(40);
const cases = [
  ['log in', () => useLogIn(), { phone: '+6281298765432', password: 'rahasia123' }, '/auth/customer/log-in'],
  [
    'sign up',
    () => useSignUp(),
    { name: 'Tara', phone: '+6281298765432', email: 'tara@example.com', password: 'rahasia123', acceptTerms: true as const },
    '/auth/customer/sign-up',
  ],
  ['verify', () => useVerifyPhone(), { verificationToken: token, code: '123456' }, '/auth/phone-verification/verify'],
  ['resend', () => useResendCode(), { verificationToken: token }, '/auth/phone-verification/resend'],
  ['forgot password', () => useForgotPassword(), { email: 'tara@example.com' }, '/auth/customer/forgot-password'],
  ['reset password', () => useResetPassword(), { token, password: 'brand-new-pass' }, '/auth/reset-password'],
  ['delete account', () => useDeleteAccount(), { password: 'rahasia123' }, '/user/delete'],
  ['change email', () => useChangeEmail(), { email: 'tara@new.example', password: 'rahasia123' }, '/user/email'],
  ['change password', () => useChangePassword(), { currentPassword: 'rahasia123', newPassword: 'brand-new-pass' }, '/user/password'],
  ['change phone', () => useRequestPhoneChange(), { phone: '+6281311223344', password: 'rahasia123' }, '/user/phone'],
  ['confirm phone change', () => useConfirmPhoneChange(), { code: '123456' }, '/user/phone/verify'],
] as const;

describe.each(cases)('%s while offline', (_name, useHook, input, path) => {
  it('fails at once instead of waiting to be sent later', async () => {
    server.use(mockApi.post(path, () => networkError()));
    onlineManager.setOnline(false);
    const { result } = await renderHook(() => ({ mutation: useHook(), client: useQueryClient() }), { wrapper: createTestWrapper() });

    await act(() => (result.current.mutation.mutateAsync as (i: typeof input) => Promise<unknown>)(input).catch(() => {}));

    await waitFor(() => expect(result.current.mutation.isError).toBe(true));
    expect(result.current.client.getMutationCache().getAll().some((m) => m.state.isPaused)).toBe(false);
  });

  it('keeps nothing of what was sent once the screen is gone', async () => {
    server.use(mockApi.post(path, () => networkError()));
    const { result, unmount } = await renderHook(() => ({ mutation: useHook(), client: useQueryClient() }), { wrapper: createTestWrapper() });
    const client = result.current.client;

    await act(() => (result.current.mutation.mutateAsync as (i: typeof input) => Promise<unknown>)(input).catch(() => {}));
    await unmount();

    await waitFor(() => expect(client.getMutationCache().getAll()).toHaveLength(0));
  });
});
