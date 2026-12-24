import type { SessionStore, SessionTokens } from '@sernus/api-client';
import type { QueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { discardUnsentWrites, unsentWrites, type Outbox } from './outbox.js';

export type AuthStatus = 'loading' | 'signedIn' | 'signedOut';

export interface AuthContextValue {
  status: AuthStatus;
  /** Writes not sent yet: warn before signing out that they will be lost (owner decided 2026-12-24). */
  unsentWrites: number;
  signIn(tokens: SessionTokens): Promise<void>;
  /** Ends the session on the server when it can, then forgets tokens, loaded data and unsent writes. */
  signOut(): Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export interface AuthProviderProps {
  tokens: SessionStore;
  queryClient: QueryClient;
  outbox: Outbox;
  /** `POST /auth/log-out` with the refresh token. */
  logOut: (refreshToken: string) => Promise<unknown>;
  /** The API client's session-ended signal (the tokens are already cleared). */
  subscribeSessionEnded: (listener: () => void) => () => void;
  children: ReactNode;
}

/**
 * Whether someone is signed in on this phone. Who they are comes from the server (`useSession`);
 * this only holds the status for the route guards, and the sign-in and sign-out steps.
 */
export function AuthProvider({ tokens, queryClient, outbox, logOut, subscribeSessionEnded, children }: AuthProviderProps) {
  const [status, setStatus] = useState<AuthStatus>('loading');

  const forget = useCallback(async () => {
    await discardUnsentWrites(queryClient, outbox).catch(() => {});
    queryClient.clear();
    setStatus('signedOut');
  }, [queryClient, outbox]);

  useEffect(() => {
    let active = true;
    void Promise.resolve(tokens.read()).then(
      (saved) => active && setStatus(saved ? 'signedIn' : 'signedOut'),
      () => active && setStatus('signedOut'),
    );
    return () => {
      active = false;
    };
  }, [tokens]);

  useEffect(() => subscribeSessionEnded(() => void forget()), [subscribeSessionEnded, forget]);

  const cache = queryClient.getMutationCache();
  const unsent = useSyncExternalStore(
    useCallback((onChange) => cache.subscribe(onChange), [cache]),
    () => unsentWrites(queryClient),
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      unsentWrites: unsent,
      async signIn(next) {
        await tokens.write(next);
        setStatus('signedIn');
      },
      async signOut() {
        const saved = await tokens.read();
        if (saved) await logOut(saved.refreshToken).catch(() => {});
        await tokens.clear();
        await forget();
      },
    }),
    [status, unsent, tokens, logOut, forget],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth needs an AuthProvider');
  return value;
}
