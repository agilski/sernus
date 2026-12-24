import { apiError, mockApi, type ApiBody } from '@sernus/api-mocks';
import { renderHook, waitFor } from '@testing-library/react-native';

import { tokens } from '@/utils/session';
import { createTestWrapper } from '@/utils/test-providers';
import { server } from '@/utils/test-server';

import { useSession } from './use-session';

const me: ApiBody<'/user', 'get'> = {
  userId: 'u1',
  kind: 'staff',
  name: 'Budi',
  phone: '+6281100000001',
  email: 'budi@example.com',
  emailConfirmed: true,
  pendingEmail: null,
  locale: 'en',
  ban: null,
  warnings: [],
};

const business = (role: 'owner' | 'admin' | 'operator'): ApiBody<'/provider/business', 'get'> => ({
  id: '01890000-0000-7000-8000-0000000000aa',
  name: 'Sejuk AC',
  status: 'live',
  categoryId: null,
  role,
  suspension: null,
});

afterEach(() => tokens.clear());

describe('useSession', () => {
  it('loads the signed-in member and their role in the business', async () => {
    await tokens.write({ accessToken: 'a1', refreshToken: 'r1' });
    // The business answers only after the user has, so the session counts as loaded once both have.
    let answerBusiness = () => {};
    const businessAnswered = new Promise<void>((resolve) => (answerBusiness = resolve));
    server.use(
      mockApi.get('/user', me),
      mockApi.get('/provider/business', async () => {
        await businessAnswered;
        return business('admin');
      }),
    );

    const { result } = await renderHook(() => useSession(), { wrapper: createTestWrapper() });

    await waitFor(() => expect(result.current.user?.name).toBe('Budi'));
    expect(result.current.isLoading).toBe(true);
    answerBusiness();
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.role).toBe('admin');
    expect(result.current.business?.name).toBe('Sejuk AC');
  });

  it('has no business or role for someone not in a team yet', async () => {
    await tokens.write({ accessToken: 'a1', refreshToken: 'r1' });
    server.use(mockApi.get('/user', me), mockApi.get('/provider/business', () => apiError(403, 'NOT_A_MEMBER')));

    const { result } = await renderHook(() => useSession(), { wrapper: createTestWrapper() });

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.user?.name).toBe('Budi');
    expect(result.current.business).toBeNull();
    expect(result.current.role).toBeNull();
    expect(result.current.error).toBeNull();
  });

  it('asks nothing while signed out', async () => {
    const asked = jest.fn();
    server.use(
      mockApi.get('/user', () => {
        asked();
        return apiError(401, 'UNAUTHENTICATED');
      }),
      mockApi.get('/provider/business', () => {
        asked();
        return apiError(401, 'UNAUTHENTICATED');
      }),
    );

    const { result } = await renderHook(() => useSession(), { wrapper: createTestWrapper() });

    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.user).toBeUndefined();
    expect(result.current.business).toBeNull();
    expect(asked).not.toHaveBeenCalled();
  });
});
