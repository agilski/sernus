import { useAuth } from '@sernus/mobile-core';
import { useMutation } from '@tanstack/react-query';

import { authMutationOptions } from '@/hooks/auth-mutation-options';
import { api } from '@/utils/api';
import { unwrap } from '@/utils/api-error';

export interface LogInInput {
  phone: string;
  password: string;
}

/**
 * Log in with phone and password (CA-09). Refusals throw `ApiRequestError`: `INVALID_CREDENTIALS`,
 * or `LOG_IN_LOCKED` with `details.retryAt` after 5 wrong passwords.
 */
export function useLogIn() {
  const { signIn } = useAuth();
  return useMutation({
    ...authMutationOptions,
    mutationFn: async (input: LogInInput) => {
      const session = unwrap(await api.POST('/auth/customer/log-in', { body: input }));
      await signIn({ accessToken: session.accessToken, refreshToken: session.refreshToken });
    },
  });
}
