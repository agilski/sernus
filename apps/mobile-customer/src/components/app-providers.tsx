import { AuthProvider } from '@sernus/mobile-core';
import type { QueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { KeyboardProvider } from 'react-native-keyboard-controller';

import { forgetAccountData } from '@/utils/account-data';
import { api } from '@/utils/api';
import { outbox } from '@/utils/query-client';
import { sessionEnded, tokens } from '@/utils/session';

import { RealtimeProvider } from './realtime-provider';

const logOut = (refreshToken: string) => api.POST('/auth/log-out', { body: { refreshToken } });

/** Sign-in status, the live socket and keyboard tracking for the whole app, wired to this app's tokens, outbox and API. */
export function AppProviders({ queryClient, children }: { queryClient: QueryClient; children: ReactNode }) {
  return (
    <KeyboardProvider>
      <AuthProvider tokens={tokens} queryClient={queryClient} outbox={outbox} logOut={logOut} subscribeSessionEnded={sessionEnded.subscribe} onForget={forgetAccountData}>
        <RealtimeProvider queryClient={queryClient}>{children}</RealtimeProvider>
      </AuthProvider>
    </KeyboardProvider>
  );
}
