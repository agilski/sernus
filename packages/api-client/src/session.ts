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
      if (response.ok) {
        const next = (await response.json()) as SessionTokens;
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

  const pending = new Map<string, Request>();

  const middleware: Middleware = {
    async onRequest({ request, id }) {
      const tokens = await store.read();
      if (tokens) request.headers.set('Authorization', `Bearer ${tokens.accessToken}`);
      pending.set(id, request.clone());
      return request;
    },
    onError({ id }) {
      pending.delete(id);
    },
    async onResponse({ request, response, id }) {
      const copy = pending.get(id);
      pending.delete(id);
      const sent = bearer(request);
      if (response.status !== 401 || !sent || !copy) return undefined;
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
