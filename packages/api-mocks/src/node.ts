import type { RequestHandler } from 'msw';
import { setupServer, type SetupServer } from 'msw/node';

type ListenOptions = NonNullable<Parameters<SetupServer['listen']>[0]>;

/**
 * An `msw/node` server for Vitest and Jest. A request no handler answers fails the test
 * (`onUnhandledFrame: 'error'`), so a test never reaches a real server by accident.
 */
export function createApiServer(...handlers: RequestHandler[]): SetupServer {
  const server = setupServer(...handlers);
  const listen = server.listen.bind(server);
  server.listen = (options?: ListenOptions) => listen({ onUnhandledFrame: 'error', ...options });
  return server;
}
