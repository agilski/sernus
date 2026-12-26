import { AuthProvider } from '@sernus/mobile-core';
import type { QueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';

import { forgetAccountData } from '@/utils/account-data';
import { api } from '@/utils/api';
import { outbox } from '@/utils/query-client';
import { sessionEnded, tokens } from '@/utils/session';

const logOut = (refreshToken: string) => api.POST('/auth/log-out', { body: { refreshToken } });

/** Sign-in status for the whole app, wired to this app's tokens, outbox and API. */
export function AppProviders({ queryClient, children }: { queryClient: QueryClient; children: ReactNode }) {
  return (
    <AuthProvider tokens={tokens} queryClient={queryClient} outbox={outbox} logOut={logOut} subscribeSessionEnded={sessionEnded.subscribe} onForget={forgetAccountData}>
      {children}
    </AuthProvider>
  );
}
