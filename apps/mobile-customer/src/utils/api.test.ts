import { apiError, mockApi } from '@sernus/api-mocks';

import { api } from './api';
import { sessionEnded, tokens } from './session';
import { server } from './test-server';

const session = { userId: 'u1', kind: 'customer', emailConfirmed: true } as const;
const pair = (n: number) => ({ accessToken: `a${n}`, refreshToken: `r${n}` });

afterEach(() => tokens.clear());

describe('api', () => {
  it('sends the saved access token with each request', async () => {
    await tokens.write(pair(1));
    let authorization: string | null = null;
    server.use(
      mockApi.get('/auth/session', ({ request }) => {
        authorization = request.headers.get('Authorization');
        return session;
      }),
    );

    await api.GET('/auth/session');

    expect(authorization).toBe('Bearer a1');
  });

  it('refreshes an expired access token, keeps the new pair and sends the request again', async () => {
    await tokens.write(pair(1));
    server.use(
      mockApi.get('/auth/session', ({ request }) =>
        request.headers.get('Authorization') === 'Bearer a2' ? session : apiError(401, 'ACCESS_TOKEN_EXPIRED'),
      ),
      mockApi.post('/auth/refresh', { userId: 'u1', ...pair(2), accessTokenExpiresAt: '2026-12-24T10:15:00.000Z', refreshTokenExpiresAt: '2027-01-23T10:00:00.000Z' }),
    );

    const { data } = await api.GET('/auth/session');

    expect(data).toEqual(session);
    expect(await tokens.read()).toEqual(pair(2));
  });

  it('forgets the tokens and tells the app when the session has ended', async () => {
    await tokens.write(pair(1));
    const listener = jest.fn();
    const unsubscribe = sessionEnded.subscribe(listener);
    server.use(mockApi.get('/auth/session', () => apiError(401, 'SESSION_ENDED')));

    await api.GET('/auth/session');
    unsubscribe();

    expect(listener).toHaveBeenCalledTimes(1);
    expect(await tokens.read()).toBeNull();
  });
});
