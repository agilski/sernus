import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSernusClient, type SessionStore, type SessionTokens } from './index.js';

// A fake API: access tokens a1, a2, … and single-use refresh tokens r1, r2, …
let current: SessionTokens;
let issued: number;
let usedRefresh: Set<string>;
let refreshCalls: number;
let refreshAnswer: 'ok' | 'ended' | 'conflict' | 'offline';
let beforeAnswer: (() => void | Promise<void>) | undefined;
let duringRefresh: (() => void) | undefined;
/** Runs when the app reads an answer's body (the gap between the answer and what the app does with it). */
let whileReadingBody: (() => void) | undefined;

function watched(response: Response): Response {
  const read = response.json.bind(response);
  const clone = response.clone.bind(response);
  response.json = async () => {
    whileReadingBody?.();
    return read();
  };
  response.clone = () => watched(clone());
  return response;
}
const json = (status: number, body: unknown) => watched(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));
const error = (status: number, code: string) => json(status, { error: { code, message: code } });

async function fakeApi(input: Request | string, init?: RequestInit): Promise<Response> {
  const request = input instanceof Request ? input : new Request(input, init);
  const path = new URL(request.url).pathname;
  if (path === '/auth/refresh') {
    refreshCalls += 1;
    await new Promise((resolve) => setTimeout(resolve, 5));
    duringRefresh?.();
    if (refreshAnswer === 'offline') throw new TypeError('fetch failed');
    if (refreshAnswer === 'ended') return error(401, 'SESSION_ENDED');
    if (refreshAnswer === 'conflict') return error(409, 'CONFLICT');
    const { refreshToken } = (await request.json()) as { refreshToken: string };
    if (refreshToken !== current.refreshToken || usedRefresh.has(refreshToken)) return error(401, 'SESSION_ENDED');
    usedRefresh.add(refreshToken);
    issued += 1;
    current = { accessToken: `a${issued}`, refreshToken: `r${issued}` };
    return json(200, { userId: 'u', ...current, accessTokenExpiresAt: 'x', refreshTokenExpiresAt: 'y' });
  }
  // A real server reads the body before it answers, even a 401.
  const body = request.method === 'POST' ? await request.json() : undefined;
  await beforeAnswer?.();
  const auth = request.headers.get('Authorization');
  if (path === '/auth/session' && auth === 'Bearer gone') return error(401, 'SESSION_ENDED');
  if (!auth) return error(401, 'UNAUTHENTICATED');
  if (auth !== `Bearer ${current.accessToken}`) return error(401, 'ACCESS_TOKEN_EXPIRED');
  if (request.method === 'POST') return json(200, { echoed: body });
  return json(200, { userId: 'u', kind: 'customer', emailConfirmed: true });
}

function memoryStore(initial: SessionTokens | null): SessionStore & { value: SessionTokens | null } {
  return {
    value: initial,
    read() {
      return this.value;
    },
    write(tokens) {
      this.value = tokens;
    },
    clear() {
      this.value = null;
    },
  };
}

beforeEach(() => {
  current = { accessToken: 'a1', refreshToken: 'r1' };
  issued = 1;
  usedRefresh = new Set();
  refreshCalls = 0;
  refreshAnswer = 'ok';
  beforeAnswer = undefined;
  duringRefresh = undefined;
  whileReadingBody = undefined;
  vi.stubGlobal('fetch', vi.fn(fakeApi));
});
afterEach(() => vi.unstubAllGlobals());

function setup(initial: SessionTokens | null = { accessToken: 'a1', refreshToken: 'r1' }) {
  const store = memoryStore(initial);
  const onSessionEnded = vi.fn();
  const api = createSernusClient({ baseUrl: 'http://api.test', session: store, onSessionEnded });
  return { api, store, onSessionEnded };
}

/** The server moved on: the app's access token is stale, its refresh token still good. */
const expireAccessToken = () => {
  current = { accessToken: 'a1-rotated', refreshToken: 'r1' };
};

describe('session client', () => {
  it('sends the saved access token', async () => {
    const { api } = setup();

    const { data } = await api.GET('/auth/session');

    expect(data?.userId).toBe('u');
  });

  it('refreshes an expired access token once, saves the new pair and sends the request again, body included', async () => {
    const { api, store } = setup();
    expireAccessToken();

    const { data, response } = await api.POST('/auth/log-out', { body: { refreshToken: 'whatever' } });

    expect(response.status).toBe(200);
    expect(data).toEqual({ echoed: { refreshToken: 'whatever' } });
    expect(store.value).toEqual({ accessToken: 'a2', refreshToken: 'r2' });
    expect(refreshCalls).toBe(1);
  });

  it('shares one refresh between requests that expire together (a refresh token works only once)', async () => {
    const { api, onSessionEnded } = setup();
    expireAccessToken();

    const results = await Promise.all([api.GET('/auth/session'), api.GET('/auth/session'), api.GET('/auth/session')]);

    expect(results.map((r) => r.response.status)).toEqual([200, 200, 200]);
    expect(refreshCalls).toBe(1);
    expect(onSessionEnded).not.toHaveBeenCalled();
  });

  it('sends the request again with the newer token when another request already refreshed', async () => {
    const { api, store } = setup();
    beforeAnswer = async () => {
      // Another request (or the socket) refreshed while this one was on its way with the old token.
      if (store.value?.accessToken === 'a1') await api.refreshSession();
    };

    const { response } = await api.GET('/auth/session');

    expect(response.status).toBe(200);
    expect(refreshCalls).toBe(1);
  });

  it('signs out once when the refresh is refused (session ended)', async () => {
    const { api, store, onSessionEnded } = setup();
    expireAccessToken();
    refreshAnswer = 'ended';

    const results = await Promise.all([api.GET('/auth/session'), api.GET('/auth/session')]);

    expect(results.map((r) => r.response.status)).toEqual([401, 401]);
    expect(store.value).toBeNull();
    expect(onSessionEnded).toHaveBeenCalledTimes(1);
  });

  it('signs out when the server says the session ended, without trying to refresh', async () => {
    const { api, store, onSessionEnded } = setup({ accessToken: 'gone', refreshToken: 'r1' });

    const { error: body } = await api.GET('/auth/session');

    expect(body).toEqual({ error: { code: 'SESSION_ENDED', message: 'SESSION_ENDED' } });
    expect(store.value).toBeNull();
    expect(onSessionEnded).toHaveBeenCalledTimes(1);
    expect(refreshCalls).toBe(0);
  });

  it('keeps the tokens when the refresh fails for lack of signal, and answers with the 401', async () => {
    const { api, store, onSessionEnded } = setup();
    expireAccessToken();
    refreshAnswer = 'offline';

    const { response } = await api.GET('/auth/session');

    expect(response.status).toBe(401);
    expect(store.value).toEqual({ accessToken: 'a1', refreshToken: 'r1' });
    expect(onSessionEnded).not.toHaveBeenCalled();
  });

  it('keeps the tokens on a refresh conflict (another refresh won) and does not sign out', async () => {
    const { api, store, onSessionEnded } = setup();
    expireAccessToken();
    refreshAnswer = 'conflict';

    const { response } = await api.GET('/auth/session');

    expect(response.status).toBe(401);
    expect(store.value).toEqual({ accessToken: 'a1', refreshToken: 'r1' });
    expect(onSessionEnded).not.toHaveBeenCalled();
  });

  it('does not sign out a visitor who was never signed in', async () => {
    const { api, onSessionEnded } = setup(null);

    const { response } = await api.GET('/auth/session');

    expect(response.status).toBe(401);
    expect(onSessionEnded).not.toHaveBeenCalled();
    expect(refreshCalls).toBe(0);
  });

  it('refreshes on demand for the socket, sharing a refresh already running', async () => {
    const { api, store } = setup();

    const [first, second] = await Promise.all([api.refreshSession(), api.refreshSession()]);

    expect([first, second]).toEqual([true, true]);
    expect(refreshCalls).toBe(1);
    expect(store.value).toEqual({ accessToken: 'a2', refreshToken: 'r2' });
  });
  describe('when the account changes while a request is on its way', () => {
    it('does not send the request again under the account that signed in meanwhile', async () => {
      const { api, store, onSessionEnded } = setup();
      expireAccessToken();
      beforeAnswer = () => {
        // Signed out and someone else signed in before the first account's request was answered.
        if (store.value?.refreshToken === 'r1') store.value = { accessToken: 'b1', refreshToken: 'rb1' };
      };

      const { response } = await api.POST('/auth/log-out', { body: { refreshToken: 'whatever' } });

      expect(response.status).toBe(401);
      expect(vi.mocked(fetch).mock.calls.filter(([input]) => input instanceof Request && input.headers.get('Authorization') === 'Bearer b1')).toHaveLength(0);
      expect(refreshCalls).toBe(0);
      expect(store.value).toEqual({ accessToken: 'b1', refreshToken: 'rb1' });
      expect(onSessionEnded).not.toHaveBeenCalled();
    });

    it("does not sign out the next account when the previous one's request finds its session ended", async () => {
      const { api, store, onSessionEnded } = setup({ accessToken: 'gone', refreshToken: 'r1' });
      beforeAnswer = () => {
        if (store.value?.refreshToken === 'r1') store.value = { accessToken: 'b1', refreshToken: 'rb1' };
      };

      await api.GET('/auth/session');

      expect(store.value).toEqual({ accessToken: 'b1', refreshToken: 'rb1' });
      expect(onSessionEnded).not.toHaveBeenCalled();
    });

    it('still sends again after its own session refreshed twice', async () => {
      const { api, store } = setup();
      await api.refreshSession();
      beforeAnswer = async () => {
        // Another request refreshed (r2 → r3) while this one was on its way with a2.
        if (store.value?.refreshToken === 'r2') await api.refreshSession();
      };

      const { response } = await api.GET('/auth/session');

      expect(response.status).toBe(200);
    });

    it('does not bring the session back when a refresh finishes after sign-out', async () => {
      const { api, store, onSessionEnded } = setup();
      duringRefresh = () => {
        store.value = null;
      };

      expect(await api.refreshSession()).toBe(false);
      expect(store.value).toBeNull();
      expect(onSessionEnded).not.toHaveBeenCalled();
    });

    it('does not bring the session back when sign-out happens while the refresh answer is read', async () => {
      const { api, store } = setup();
      whileReadingBody = () => {
        store.value = null;
      };

      expect(await api.refreshSession()).toBe(false);
      expect(store.value).toBeNull();
    });

    it('does not resend under the next account when it signs in while the 401 is read', async () => {
      const { api, store, onSessionEnded } = setup();
      expireAccessToken();
      whileReadingBody = () => {
        if (store.value?.refreshToken === 'r1') store.value = { accessToken: 'b1', refreshToken: 'rb1' };
      };

      const { response } = await api.GET('/auth/session');

      expect(response.status).toBe(401);
      expect(vi.mocked(fetch).mock.calls.some(([input]) => input instanceof Request && input.headers.get('Authorization') === 'Bearer b1')).toBe(false);
      expect(store.value).toEqual({ accessToken: 'b1', refreshToken: 'rb1' });
      expect(onSessionEnded).not.toHaveBeenCalled();
    });

    it("does not sign out the next account when it signs in while the previous one's SESSION_ENDED is read", async () => {
      const { api, store, onSessionEnded } = setup({ accessToken: 'gone', refreshToken: 'r1' });
      whileReadingBody = () => {
        if (store.value?.refreshToken === 'r1') store.value = { accessToken: 'b1', refreshToken: 'rb1' };
      };

      await api.GET('/auth/session');

      expect(store.value).toEqual({ accessToken: 'b1', refreshToken: 'rb1' });
      expect(onSessionEnded).not.toHaveBeenCalled();
    });

    it("does not hand the previous account's refreshed token to the next account's request", async () => {
      const { api, store } = setup();
      // A refreshes (slowly); meanwhile B signs in and B's request comes back expired and joins in.
      const refreshing = api.refreshSession();
      store.value = { accessToken: 'b-old', refreshToken: 'rb1' };
      current = { accessToken: 'b-new', refreshToken: 'rb1' };
      const [, b] = await Promise.all([refreshing, api.GET('/auth/session')]);

      expect(b.response.status).toBe(401);
      expect(vi.mocked(fetch).mock.calls.some(([input]) => input instanceof Request && input.headers.get('Authorization') === 'Bearer a2')).toBe(false);
    });

    it("does not sign out the next account when the previous one's refresh is refused", async () => {
      const { api, store, onSessionEnded } = setup();
      refreshAnswer = 'ended';
      duringRefresh = () => {
        store.value = { accessToken: 'b1', refreshToken: 'rb1' };
      };

      expect(await api.refreshSession()).toBe(false);
      expect(store.value).toEqual({ accessToken: 'b1', refreshToken: 'rb1' });
      expect(onSessionEnded).not.toHaveBeenCalled();
    });
  });
});
