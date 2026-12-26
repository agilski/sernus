import AsyncStorage from '@react-native-async-storage/async-storage';
import { mockApi } from '@sernus/api-mocks';
import { useAuth } from '@sernus/mobile-core';
import { act, renderHook, waitFor } from '@testing-library/react-native';

import { loadRecentSearches, rememberSearch } from '@/utils/recent-searches';
import { tokens } from '@/utils/session';
import { createTestWrapper } from '@/utils/test-providers';
import { server } from '@/utils/test-server';

afterEach(async () => {
  await tokens.clear();
  await AsyncStorage.clear();
});

describe('AppProviders', () => {
  it('logging out forgets the recent searches kept on the phone, so the next person never sees them', async () => {
    await tokens.write({ accessToken: 'a1', refreshToken: 'r1' });
    await rememberSearch('Massage at home');
    server.use(mockApi.post('/auth/log-out', () => undefined));

    const { result } = await renderHook(() => useAuth(), { wrapper: createTestWrapper() });
    await waitFor(() => expect(result.current.status).toBe('signedIn'));
    await act(() => result.current.signOut());

    expect(await loadRecentSearches()).toEqual([]);
  });
});
