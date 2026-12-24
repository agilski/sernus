import createClient, { type ClientOptions } from 'openapi-fetch';
import type { paths } from './schema.js';
import { createSession, type SessionStore } from './session.js';

export type { paths, components } from './schema.js';
export type { SessionStore, SessionTokens } from './session.js';

export interface SernusClientOptions extends ClientOptions {
  baseUrl: string;
  /** A signed-in app's tokens: sent with each request, refreshed when the access token expires. */
  session?: SessionStore;
  /** The session ended (the tokens are already cleared): show sign-in. */
  onSessionEnded?: () => void;
}

/** Typed client for the Sernus API, used by apps/web, apps/mobile-customer and apps/mobile-provider. */
export const createSernusClient = ({ session, onSessionEnded, ...options }: SernusClientOptions) => {
  // Look fetch up per request: openapi-fetch keeps the one that exists when the client is made, and the
  // apps make theirs at import, before test mocks (MSW) or error reporting wrap the global fetch.
  const client = createClient<paths>({
    fetch: (request: Request, init?: RequestInit) => globalThis.fetch(request, init),
    ...options,
  });
  const auth = session ? createSession({ baseUrl: options.baseUrl, store: session, onSessionEnded }) : null;
  if (auth) client.use(auth.middleware);
  return Object.assign(client, {
    /** Refresh the tokens now (the socket was refused): true when there is a new access token. */
    refreshSession: async () => (auth ? auth.refreshSession() : false),
  });
};

export type SernusClient = ReturnType<typeof createSernusClient>;
