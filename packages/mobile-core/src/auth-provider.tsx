import type { SessionStore, SessionTokens } from '@sernus/api-client';
import type { QueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';
import { discardUnsentWrites, unsentWrites, type Outbox } from './outbox.js';

export type AuthStatus = 'loading' | 'signedIn' | 'signedOut';

export interface AuthContextValue {
  status: AuthStatus;
  /** Writes not sent yet: warn before signing out that they will be lost (owner decided 2026-12-24). */
  unsentWrites: number;
  /** Log ins on this phone since the app started (0 = the saved session): changes even over another session. */
  logIns: number;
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
  /**
   * Forgets what the app keeps on the phone for the account (recent searches, remembered filters):
   * on sign-out (account deletion too), when the server ends the session, and on sign-in over
   * another session. A failure never stops the sign-out.
   */
  onForget?: () => Promise<void> | void;
  children: ReactNode;
}

/**
 * Whether someone is signed in on this phone. Who they are comes from the server (`useSession`);
 * this only holds the status for the route guards, and the sign-in and sign-out steps.
 */
export function AuthProvider({ tokens, queryClient, outbox, logOut, subscribeSessionEnded, onForget, children }: AuthProviderProps) {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [logIns, setLogIns] = useState(0);

  const forgetAppData = useCallback(async () => {
    try {
      await onForget?.();
    } catch {
      // Never blocks signing out.
    }
  }, [onForget]);

  const forget = useCallback(async () => {
    await discardUnsentWrites(queryClient, outbox).catch(() => {});
    await forgetAppData();
    queryClient.clear();
    setStatus('signedOut');
  }, [queryClient, outbox, forgetAppData]);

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
      logIns,
      async signIn(next) {
        // Over another session (a reset link opened while logged in): end it on the server, stop what
        // is loading for it, and once the new tokens are saved reset every query, so screens reload as
        // the new account and nothing of the old one stays or comes back.
        const previous = await tokens.read();
        if (previous) {
          await logOut(previous.refreshToken).catch(() => {});
          await forgetAppData();
          await queryClient.cancelQueries();
        }
        // Writes someone left on the phone never go out under this account.
        await discardUnsentWrites(queryClient, outbox);
        await tokens.write(next);
        if (previous) await queryClient.resetQueries();
        setLogIns((n) => n + 1);
        setStatus('signedIn');
      },
      async signOut() {
        const saved = await tokens.read();
        if (saved) await logOut(saved.refreshToken).catch(() => {});
        // The writes go before the tokens; if that fails the phone still signs out, and the error is
        // passed on (the outbox can't be restored without tokens, and signing in empties it first).
        try {
          await discardUnsentWrites(queryClient, outbox);
        } finally {
          await forgetAppData();
          await tokens.clear();
          queryClient.clear();
          setStatus('signedOut');
        }
      },
    }),
    [status, unsent, logIns, tokens, logOut, queryClient, outbox, forgetAppData],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth needs an AuthProvider');
  return value;
}
