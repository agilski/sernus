import { useAuth } from '@sernus/mobile-core';
import { useQuery } from '@tanstack/react-query';

import { api } from '@/utils/api';
import { sessionKeys } from '@/utils/query-keys';

/**
 * Who is signed in and their place in the business, from the server.
 * `business` and `role` are null for a staff account in no team yet; nothing is asked while signed out.
 */
export function useSession() {
  const { status } = useAuth();
  const signedIn = status === 'signedIn';

  const me = useQuery({
    queryKey: sessionKeys.me,
    enabled: signedIn,
    queryFn: async () => {
      const { data, error } = await api.GET('/user');
      if (error || !data) throw new Error('SESSION_UNAVAILABLE');
      return data;
    },
  });

  const business = useQuery({
    queryKey: sessionKeys.business,
    enabled: signedIn,
    queryFn: async () => {
      const { data, error, response } = await api.GET('/provider/business');
      if (response.status === 403 || response.status === 404) return null;
      if (error || !data) throw new Error('BUSINESS_UNAVAILABLE');
      return data;
    },
  });

  return {
    user: me.data,
    business: business.data ?? null,
    role: business.data?.role ?? null,
    isLoading: me.isLoading || business.isLoading,
    error: me.error ?? business.error,
  };
}
