import createClient, { type ClientOptions } from 'openapi-fetch';
import type { paths } from './schema.js';

export type { paths, components } from './schema.js';

export interface SernusClientOptions extends ClientOptions {
  /** Returns the current access token, if any. */
  getAccessToken?: () => string | null | undefined | Promise<string | null | undefined>;
}

/** Typed client for the Sernus API, used by apps/web, apps/mobile-customer and apps/mobile-provider. */
export const createSernusClient = ({ getAccessToken, ...options }: SernusClientOptions) => {
  // Look fetch up per request: openapi-fetch keeps the one that exists when the client is made, and the
  // apps make theirs at import, before test mocks (MSW) or error reporting wrap the global fetch.
  const client = createClient<paths>({
    fetch: (request: Request, init?: RequestInit) => globalThis.fetch(request, init),
    ...options,
  });
  if (getAccessToken) {
    client.use({
      async onRequest({ request }) {
        const token = await getAccessToken();
        if (token) request.headers.set('Authorization', `Bearer ${token}`);
        return request;
      },
    });
  }
  return client;
};

export type SernusClient = ReturnType<typeof createSernusClient>;
