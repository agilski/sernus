import { createSernusClient } from '@sernus/api-client';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { apiError, mockApi, networkError, type ApiBody } from './index.js';
import { createApiServer } from './node.js';

const server = createApiServer();
const api = createSernusClient({ baseUrl: 'http://api.test' });

beforeAll(() => server.listen());
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

const ac: ApiBody<'/categories', 'get'>[number] = {
  id: '01890000-0000-7000-8000-000000000001',
  slug: 'ac',
  name: { en: 'AC' },
  workWord: 'job',
  doerTitle: 'technician',
  evidencePhotosRequired: true,
  briefFields: [],
  durationPreset: 'hours',
  serviceTypes: ['standard'],
  hidden: false,
};

describe('mockApi', () => {
  it('answers a route with the body it is given, whatever the base URL', async () => {
    server.use(mockApi.get('/categories', [ac]));

    const { data, response } = await api.GET('/categories');

    expect(response.status).toBe(200);
    expect(data).toEqual([ac]);
  });

  it('passes the path parameters to the resolver', async () => {
    let seen: string | undefined;
    server.use(
      mockApi.get('/providers/{id}', ({ params }) => {
        seen = params.id;
        return apiError(404, 'NOT_FOUND');
      }),
    );

    await api.GET('/providers/{id}', { params: { path: { id: 'p-1' } } });

    expect(seen).toBe('p-1');
  });

  it('gives the resolver the request body the client sent', async () => {
    let phone: string | undefined;
    server.use(
      mockApi.post('/auth/customer/log-in', async ({ body }) => {
        phone = (await body()).phone;
        return {
          userId: 'u-1',
          accessToken: 'a',
          accessTokenExpiresAt: '2026-12-24T10:00:00.000Z',
          refreshToken: 'r',
          refreshTokenExpiresAt: '2027-01-24T10:00:00.000Z',
        };
      }),
    );

    const { data } = await api.POST('/auth/customer/log-in', { body: { phone: '+628111', password: 'x' } });

    expect(phone).toBe('+628111');
    expect(data?.accessToken).toBe('a');
  });

  it('answers 204 with no body when the route returns none', async () => {
    server.use(mockApi.post('/auth/log-out', undefined));

    const { response } = await api.POST('/auth/log-out', { body: { refreshToken: 'r' } });

    expect(response.status).toBe(204);
    expect(await response.text()).toBe('');
  });

  it('answers with the status it is told', async () => {
    server.use(mockApi.get('/categories', [], { status: 203 }));

    const { response } = await api.GET('/categories');

    expect(response.status).toBe(203);
  });
});

describe('apiError', () => {
  it('answers in the API error shape, so clients read the code as they do from the real API', async () => {
    server.use(mockApi.get('/categories', () => apiError(422, 'RULE_VIOLATION', { details: { rule: 'X' } })));

    const { error, response } = await api.GET('/categories');

    expect(response.status).toBe(422);
    expect(error).toEqual({ error: { code: 'RULE_VIOLATION', message: 'RULE_VIOLATION', details: { rule: 'X' } } });
  });
});

describe('networkError', () => {
  it('fails the request as a phone with no signal would', async () => {
    server.use(mockApi.get('/categories', () => networkError()));

    await expect(api.GET('/categories')).rejects.toThrow(TypeError);
  });
});

describe('createApiServer', () => {
  it('fails a request no handler answers, so a test never reaches a real server', async () => {
    const error = await api.GET('/areas').catch((e: unknown) => e);

    expect(String((error as Error).cause)).toMatch(/MSW|unhandled/i);
  });
});

// Type checks (tsc -p tsconfig.test.json): wrong routes and shapes don't compile.
export function typeChecks() {
  // @ts-expect-error: not a route
  mockApi.get('/nope', []);
  // @ts-expect-error: /categories has no POST
  mockApi.post('/categories', []);
  // @ts-expect-error: the body must match the route's response
  mockApi.get('/categories', [{ slug: 1 }]);
  // @ts-expect-error: no such path parameter
  mockApi.get('/providers/{id}', ({ params }) => apiError(404, params.slug));
}
