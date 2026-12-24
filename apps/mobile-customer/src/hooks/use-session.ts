import { useAuth } from '@sernus/mobile-core';
import { useQuery } from '@tanstack/react-query';

import { api } from '@/utils/api';
import { sessionKeys } from '@/utils/query-keys';

/** Who is signed in, from the server (`GET /user`); nothing is asked while signed out. */
export function useSession() {
  const { status } = useAuth();
  return useQuery({
    queryKey: sessionKeys.me,
    enabled: status === 'signedIn',
    queryFn: async () => {
      const { data, error } = await api.GET('/user');
      if (error || !data) throw new Error('SESSION_UNAVAILABLE');
      return data;
    },
  });
}
