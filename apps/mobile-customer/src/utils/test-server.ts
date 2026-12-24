// The MSW server every Jest test runs against (started in jest-setup.ts). Add handlers per test with
// `server.use(mockApi.get(...))` from @sernus/api-mocks; a request no handler answers fails the test.
import { createApiServer } from '@sernus/api-mocks/node';

export const server = createApiServer();
