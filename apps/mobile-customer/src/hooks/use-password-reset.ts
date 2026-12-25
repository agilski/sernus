import { useAuth } from '@sernus/mobile-core';
import { useMutation } from '@tanstack/react-query';

import { authMutationOptions } from '@/hooks/auth-mutation-options';
import { api } from '@/utils/api';
import { unwrap } from '@/utils/api-error';

/**
 * Forgot password (CA-11): asks for a reset link to this email. The API answers the same whether or
 * not an account confirmed it, so the screen always goes on to Check your email.
 */
export function useForgotPassword() {
  return useMutation({
    ...authMutationOptions,
    mutationFn: async ({ email }: { email: string }) => {
      unwrap(await api.POST('/auth/customer/forgot-password', { body: { email: email.trim() } }));
    },
  });
}

/**
 * Set a new password with the emailed link's token (CA-11, CA-12); every other device is logged out
 * and this phone is logged in. Refusal: `EMAIL_LINK_EXPIRED` (used, older than 30 minutes, or not the newest).
 */
export function useResetPassword() {
  const { signIn } = useAuth();
  return useMutation({
    ...authMutationOptions,
    mutationFn: async (input: { token: string; password: string }) => {
      const session = unwrap(await api.POST('/auth/reset-password', { body: input }));
      await signIn({ accessToken: session.accessToken, refreshToken: session.refreshToken });
    },
  });
}
