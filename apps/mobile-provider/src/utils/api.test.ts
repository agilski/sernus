import { apiError, mockApi } from '@sernus/api-mocks';
import * as SecureStore from 'expo-secure-store';

import { ACCESS_TOKEN_KEY, api } from './api';
import { server } from './test-server';

jest.mock('expo-secure-store', () => ({ getItemAsync: jest.fn() }));
const savedToken = jest.mocked(SecureStore.getItemAsync);

describe('api', () => {
  it('sends the saved access token with each request', async () => {
    savedToken.mockImplementation(async (key) => (key === ACCESS_TOKEN_KEY ? 'token-1' : null));
    let authorization: string | null = null;
    server.use(
      mockApi.get('/user', ({ request }) => {
        authorization = request.headers.get('Authorization');
        return apiError(401, 'UNAUTHENTICATED');
      }),
    );

    await api.GET('/user');

    expect(authorization).toBe('Bearer token-1');
  });

  it('sends no token when none is saved', async () => {
    savedToken.mockResolvedValue(null);
    let authorization: string | null = 'unset';
    server.use(
      mockApi.get('/user', ({ request }) => {
        authorization = request.headers.get('Authorization');
        return apiError(401, 'UNAUTHENTICATED');
      }),
    );

    const { error } = await api.GET('/user');

    expect(authorization).toBeNull();
    expect(error).toEqual({ error: { code: 'UNAUTHENTICATED', message: 'UNAUTHENTICATED' } });
  });
});
