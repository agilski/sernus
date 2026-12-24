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
  let refreshing: Promise<{ accessToken: string; session: string } | null> | null = null;

  /**
   * Which session a refresh token belongs to: the first refresh token of that sign-in. A refresh
   * carries the session on; signing out or in starts another. A request is only sent again, and the
   * phone only signed out, while the session it was sent in is still the stored one, so one
   * account's write never goes out under the next account's token.
   */
  const firstOf = new Map<string, string>();
  const sessionOf = (refreshToken: string) => firstOf.get(refreshToken) ?? refreshToken;
  /** The stored tokens, if they still belong to `session`. Act on them right away, with no await between. */
  const tokensOf = async (session: string) => {
    const tokens = await store.read();
    return tokens && sessionOf(tokens.refreshToken) === session ? tokens : null;
  };

  /** Signs out, unless the phone already moved on to another session. */
  const end = async (session: string) => {
    if (!(await tokensOf(session))) return;
    await store.clear();
    onSessionEnded?.();
  };

  /** One refresh at a time, shared by everyone who needs it: the new access token and its session, or null. */
  const refresh = (): Promise<{ accessToken: string; session: string } | null> => {
    refreshing ??= (async () => {
      const tokens = await store.read();
      if (!tokens) return null;
      const session = sessionOf(tokens.refreshToken);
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
      const next = response.ok ? ((await response.json()) as SessionTokens) : null;
      // Signed out or in while it ran: the answer belongs to a session that is gone. Checked right
      // before the write, with nothing awaited in between.
      if ((await store.read())?.refreshToken !== tokens.refreshToken) return null;
      if (next) {
        firstOf.set(next.refreshToken, session);
        await store.write({ accessToken: next.accessToken, refreshToken: next.refreshToken });
        return { accessToken: next.accessToken, session };
      }
      // 409: another refresh with this token won (another copy of the app); keep what is stored.
      if (response.status === 401) {
        await store.clear();
        onSessionEnded?.();
      }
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
      if (response.status !== 401 || !sent || !sentWith?.session) return undefined;
      const { copy, session } = sentWith;
      const code = await errorCode(response);
      if (code === 'SESSION_ENDED' || code === 'UNAUTHENTICATED') {
        await end(session);
        return undefined;
      }
      if (code !== 'ACCESS_TOKEN_EXPIRED') return undefined;
      // Only ever resend with a token of the session the request was made in.
      const now = await tokensOf(session);
      if (!now) return undefined;
      // Another request may have refreshed while this one was on its way.
      const fresh = now.accessToken !== sent ? now.accessToken : await refresh().then((r) => (r?.session === session ? r.accessToken : null));
      if (!fresh) return undefined;
      copy.headers.set('Authorization', `Bearer ${fresh}`);
      return globalThis.fetch(copy);
    },
  };

  return {
    middleware,
    /** Refresh now (the socket was refused): true when there is a new access token. */
    refreshSession: async () => (await refresh()) !== null,
  };
}
