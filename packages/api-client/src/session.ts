import type { Middleware } from 'openapi-fetch';

/**
 * A signed-in app's tokens (architecture → Authentication): 15-minute access tokens and refresh
 * tokens that work once each (a used one sent again ends the session). The API's 401 code says what
 * to do: ACCESS_TOKEN_EXPIRED → refresh and send again; SESSION_ENDED or UNAUTHENTICATED → sign in.
 */

type MaybePromise<T> = T | Promise<T>;

export interface SessionTokens {
  accessToken: string;
  refreshToken: string;
}

/** Where the app keeps its tokens (Secure Store on the phones). */
export interface SessionStore {
  read(): MaybePromise<SessionTokens | null>;
  write(tokens: SessionTokens): MaybePromise<void>;
  clear(): MaybePromise<void>;
}

export interface SessionOptions {
  baseUrl: string;
  store: SessionStore;
  /** The session ended (refresh refused, logged out elsewhere, banned): the app shows sign-in. */
  onSessionEnded?: () => void;
}

const errorCode = async (response: Response): Promise<string | undefined> => {
  try {
    const body = (await response.clone().json()) as { error?: { code?: unknown } };
    return typeof body.error?.code === 'string' ? body.error.code : undefined;
  } catch {
    return undefined;
  }
};

const bearer = (request: Request) => /^Bearer (.+)$/.exec(request.headers.get('Authorization') ?? '')?.[1];

export function createSession({ baseUrl, store, onSessionEnded }: SessionOptions) {
  const refreshUrl = `${baseUrl.replace(/\/+$/, '')}/auth/refresh`;
  let refreshing: Promise<string | null> | null = null;

  /**
   * Which session a refresh token belongs to: the first refresh token of that sign-in. A refresh
   * carries the session on; signing out or in starts another. A request is only sent again, and the
   * phone only signed out, while the session it was sent in is still the stored one, so one
   * account's write never goes out under the next account's token.
   */
  const firstOf = new Map<string, string>();
  const sessionOf = (refreshToken: string) => firstOf.get(refreshToken) ?? refreshToken;
  const storedSession = async () => {
    const tokens = await store.read();
    return tokens ? sessionOf(tokens.refreshToken) : null;
  };

  const end = async () => {
    await store.clear();
    onSessionEnded?.();
  };

  /** One refresh at a time, shared by everyone who needs it: the new access token, or null. */
  const refresh = (): Promise<string | null> => {
    refreshing ??= (async () => {
      const tokens = await store.read();
      if (!tokens) return null;
      let response: Response;
      try {
        response = await globalThis.fetch(refreshUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refreshToken: tokens.refreshToken }),
        });
      } catch {
        return null; // No signal: keep the tokens and try again later.
      }
      // Signed out or in while it ran: the answer belongs to a session that is gone.
      if ((await store.read())?.refreshToken !== tokens.refreshToken) return null;
      if (response.ok) {
        const next = (await response.json()) as SessionTokens;
        firstOf.set(next.refreshToken, sessionOf(tokens.refreshToken));
        await store.write({ accessToken: next.accessToken, refreshToken: next.refreshToken });
        return next.accessToken;
      }
      // 409: another refresh with this token won (another copy of the app); keep what is stored.
      if (response.status === 401) await end();
      return null;
    })().finally(() => {
      refreshing = null;
    });
    return refreshing;
  };

  const pending = new Map<string, { copy: Request; session: string | null }>();

  const middleware: Middleware = {
    async onRequest({ request, id }) {
      const tokens = await store.read();
      if (tokens) request.headers.set('Authorization', `Bearer ${tokens.accessToken}`);
      pending.set(id, { copy: request.clone(), session: tokens ? sessionOf(tokens.refreshToken) : null });
      return request;
    },
    onError({ id }) {
      pending.delete(id);
    },
    async onResponse({ request, response, id }) {
      const sentWith = pending.get(id);
      pending.delete(id);
      const sent = bearer(request);
      if (response.status !== 401 || !sent || !sentWith) return undefined;
      if (sentWith.session === null || (await storedSession()) !== sentWith.session) return undefined;
      const { copy } = sentWith;
      const code = await errorCode(response);
      if (code !== 'ACCESS_TOKEN_EXPIRED') {
        if (code === 'SESSION_ENDED' || code === 'UNAUTHENTICATED') await end();
        return undefined;
      }
      // Another request may have refreshed while this one was on its way.
      const stored = (await store.read())?.accessToken;
      const token = stored && stored !== sent ? stored : await refresh();
      if (!token) return undefined;
      copy.headers.set('Authorization', `Bearer ${token}`);
      return globalThis.fetch(copy);
    },
  };

  return {
    middleware,
    /** Refresh now (the socket was refused): true when there is a new access token. */
    refreshSession: async () => (await refresh()) !== null,
  };
}
