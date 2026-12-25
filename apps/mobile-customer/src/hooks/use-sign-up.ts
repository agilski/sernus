import { useAuth } from '@sernus/mobile-core';
import type { VerificationChannel } from '@sernus/contracts';
import { useMutation } from '@tanstack/react-query';

import { authMutationOptions } from '@/hooks/auth-mutation-options';
import { api } from '@/utils/api';
import { unwrap } from '@/utils/api-error';
import { i18n } from '@/utils/i18n';

export interface SignUpInput {
  name: string;
  phone: string;
  email: string;
  password: string;
  acceptTerms: true;
}

/**
 * Create the customer account (CA-01). Returns the attempt's secret `verificationToken` and where the
 * code went; keep the token in memory only. Refusals: `PHONE_TAKEN`, `VALIDATION_FAILED` (with issues),
 * `VERIFICATION_SEND_FAILED`, `VERIFICATION_SEND_LIMIT`.
 */
export function useSignUp() {
  return useMutation({
    ...authMutationOptions,
    mutationFn: async (input: SignUpInput) =>
      unwrap(await api.POST('/auth/customer/sign-up', { body: { ...input, locale: i18n.language === 'id' ? 'id' : 'en' } })),
  });
}

/**
 * Check the 6-digit code; a right one activates the account and logs this phone in. Refusals:
 * `VERIFICATION_CODE_INVALID`, `VERIFICATION_CODE_EXPIRED`, `VERIFICATION_LOCKED` (5 wrong codes).
 */
export function useVerifyPhone() {
  const { signIn } = useAuth();
  return useMutation({
    ...authMutationOptions,
    mutationFn: async (input: { verificationToken: string; code: string }) => {
      const session = unwrap(await api.POST('/auth/phone-verification/verify', { body: input }));
      await signIn({ accessToken: session.accessToken, refreshToken: session.refreshToken });
    },
  });
}

/** Resend code, or Send by SMS. Refusal: `VERIFICATION_RESEND_TOO_SOON` before `resendAvailableAt`. */
export function useResendCode() {
  return useMutation({
    ...authMutationOptions,
    mutationFn: async (input: { verificationToken: string; channel?: VerificationChannel }) =>
      unwrap(await api.POST('/auth/phone-verification/resend', { body: input })),
  });
}
