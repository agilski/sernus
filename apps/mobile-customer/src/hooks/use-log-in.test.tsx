import { apiError, mockApi, type ApiBody } from '@sernus/api-mocks';
import { useAuth } from '@sernus/mobile-core';
import { act, renderHook, waitFor } from '@testing-library/react-native';

import { tokens } from '@/utils/session';
import { createTestWrapper } from '@/utils/test-providers';
import { server } from '@/utils/test-server';

import { useLogIn } from './use-log-in';

const session: ApiBody<'/auth/customer/log-in', 'post'> = {
  userId: 'u1',
  accessToken: 'access-1',
  accessTokenExpiresAt: '2026-12-25T10:15:00.000Z',
  refreshToken: 'refresh-1',
  refreshTokenExpiresAt: '2027-01-24T10:00:00.000Z',
};

afterEach(() => tokens.clear());

const renderLogIn = async () => {
  const { result } = await renderHook(() => ({ logIn: useLogIn(), auth: useAuth() }), { wrapper: createTestWrapper() });
  await waitFor(() => expect(result.current.auth.status).toBe('signedOut'));
  return result;
};

describe('useLogIn', () => {
  it('logs in with the phone and password and keeps the tokens', async () => {
    const sent = jest.fn();
    server.use(
      mockApi.post('/auth/customer/log-in', async ({ body }) => {
        sent(await body());
        return session;
      }),
    );
    const result = await renderLogIn();

    await act(() => result.current.logIn.mutateAsync({ phone: '0812 3456 7890', password: 'rahasia123' }));

    expect(sent).toHaveBeenCalledWith({ phone: '0812 3456 7890', password: 'rahasia123' });
    expect(result.current.auth.status).toBe('signedIn');
    await expect(tokens.read()).resolves.toEqual({ accessToken: 'access-1', refreshToken: 'refresh-1' });
  });

  it('stays logged out with the API code when the password is wrong', async () => {
    server.use(mockApi.post('/auth/customer/log-in', () => apiError(401, 'INVALID_CREDENTIALS')));
    const result = await renderLogIn();

    await act(() => result.current.logIn.mutateAsync({ phone: '081234567890', password: 'salah' }).catch(() => {}));

    await waitFor(() => expect(result.current.logIn.error).toMatchObject({ code: 'INVALID_CREDENTIALS' }));
    expect(result.current.auth.status).toBe('signedOut');
    await expect(tokens.read()).resolves.toBeNull();
  });
});
