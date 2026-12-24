// Jest: every test renders with the app's i18n instance, as the root layout does in the app.
import './i18n';

// Every test runs against the shared MSW server; handlers added in a test end with it. MSW answers
// through Node's fetch, which jest-environment.js kept aside from Expo's.
import { server } from './test-server';

declare global {
  var __nodeFetch: typeof fetch;
}
Object.defineProperty(globalThis, 'fetch', { value: globalThis.__nodeFetch, writable: true, configurable: true });

beforeAll(() => server.listen());
afterEach(() => server.resetHandlers());
afterAll(() => server.close());
