import { apiError, mockApi, type ApiBody } from '@sernus/api-mocks';
import { useAuth } from '@sernus/mobile-core';
import { act, renderHook, waitFor } from '@testing-library/react-native';

import { tokens } from '@/utils/session';
import { createTestWrapper } from '@/utils/test-providers';
import { server } from '@/utils/test-server';

import { useForgotPassword, useResetPassword } from './use-password-reset';

const token = 'r'.repeat(43);
const session: ApiBody<'/auth/reset-password', 'post'> = {
  userId: 'u1',
  accessToken: 'access-2',
  accessTokenExpiresAt: '2026-12-25T10:15:00.000Z',
  refreshToken: 'refresh-2',
  refreshTokenExpiresAt: '2027-01-24T10:00:00.000Z',
};

afterEach(() => tokens.clear());

describe('useForgotPassword', () => {
  it('asks for a customer reset link to the email, trimmed', async () => {
    const sent = jest.fn();
    server.use(
      mockApi.post('/auth/customer/forgot-password', async ({ body }) => {
        sent(await body());
        return new Response(null, { status: 202 });
      }),
    );
    const { result } = await renderHook(() => useForgotPassword(), { wrapper: createTestWrapper() });

    await act(() => result.current.mutateAsync({ email: ' tara@example.com ' }));

    expect(sent).toHaveBeenCalledWith({ email: 'tara@example.com' });
  });
});

describe('useResetPassword', () => {
  const renderReset = async () => {
    const { result } = await renderHook(() => ({ reset: useResetPassword(), auth: useAuth() }), { wrapper: createTestWrapper() });
    await waitFor(() => expect(result.current.auth.status).toBe('signedOut'));
    return result;
  };

  it('sets the new password with the link’s token and logs this phone in', async () => {
    const sent = jest.fn();
    server.use(
      mockApi.post('/auth/reset-password', async ({ body }) => {
        sent(await body());
        return session;
      }),
    );
    const result = await renderReset();

    await act(() => result.current.reset.mutateAsync({ token, password: 'brand-new-pass' }));

    expect(sent).toHaveBeenCalledWith({ token, password: 'brand-new-pass' });
    expect(result.current.auth.status).toBe('signedIn');
    await expect(tokens.read()).resolves.toEqual({ accessToken: 'access-2', refreshToken: 'refresh-2' });
  });

  it('stays logged out with EMAIL_LINK_EXPIRED for a used or old link', async () => {
    server.use(mockApi.post('/auth/reset-password', () => apiError(401, 'EMAIL_LINK_EXPIRED')));
    const result = await renderReset();

    await act(() => result.current.reset.mutateAsync({ token, password: 'brand-new-pass' }).catch(() => {}));

    await waitFor(() => expect(result.current.reset.error).toMatchObject({ code: 'EMAIL_LINK_EXPIRED' }));
    expect(result.current.auth.status).toBe('signedOut');
  });
});
