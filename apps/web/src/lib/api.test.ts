import { apiError, mockApi } from '@sernus/api-mocks';
import { describe, expect, it } from 'vitest';
import { server } from '../test/server';
import { api } from './api';

describe('api', () => {
  it('reaches the API through the shared mock server in tests', async () => {
    server.use(mockApi.get('/categories', () => apiError(503, 'UNAVAILABLE')));

    const { error, response } = await api.GET('/categories');

    expect(response.status).toBe(503);
    expect(error).toEqual({ error: { code: 'UNAVAILABLE', message: 'UNAVAILABLE' } });
  });
});
