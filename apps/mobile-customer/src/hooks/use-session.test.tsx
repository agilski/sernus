import { apiError, mockApi, type ApiBody } from '@sernus/api-mocks';
import { renderHook, waitFor } from '@testing-library/react-native';

import { tokens } from '@/utils/session';
import { createTestWrapper } from '@/utils/test-providers';
import { server } from '@/utils/test-server';

import { useSession } from './use-session';

const me: ApiBody<'/user', 'get'> = {
  userId: 'u1',
  kind: 'customer',
  name: 'Ayu',
  phone: '+6281100000000',
  email: 'ayu@example.com',
  emailConfirmed: true,
  pendingEmail: null,
  locale: 'en',
  ban: null,
  warnings: [],
};

afterEach(() => tokens.clear());

describe('useSession', () => {
  it('loads the signed-in customer from the server', async () => {
    await tokens.write({ accessToken: 'a1', refreshToken: 'r1' });
    server.use(mockApi.get('/user', me));

    const { result } = await renderHook(() => useSession(), { wrapper: createTestWrapper() });

    await waitFor(() => expect(result.current.data?.name).toBe('Ayu'));
  });

  it('asks nothing while signed out', async () => {
    const asked = jest.fn();
    server.use(
      mockApi.get('/user', () => {
        asked();
        return apiError(401, 'UNAUTHENTICATED');
      }),
    );

    const { result } = await renderHook(() => useSession(), { wrapper: createTestWrapper() });

    await waitFor(() => expect(result.current.fetchStatus).toBe('idle'));
    expect(result.current.data).toBeUndefined();
    expect(asked).not.toHaveBeenCalled();
  });
});
