import { useQuery } from '@tanstack/react-query';

import { api } from '@/utils/api';
import { unwrap } from '@/utils/api-error';
import { bookingKeys, notificationKeys } from '@/utils/query-keys';

/** Home's "Your active booking": the soonest booking from Pending to On progress, or null (owner decided 2026-12-26). Off for guests. */
export function useActiveBooking({ enabled }: { enabled: boolean }) {
  return useQuery({
    queryKey: bookingKeys.active,
    enabled,
    queryFn: async () => unwrap(await api.GET('/bookings', { params: { query: { tab: 'active', limit: 1 } } })).items[0] ?? null,
  });
}

/** The bell's unread count (`GET /notifications/summary`); 0 for guests and while loading. */
export function useBellCount({ enabled }: { enabled: boolean }): number {
  const summary = useQuery({
    queryKey: notificationKeys.summary,
    enabled,
    queryFn: async () => unwrap(await api.GET('/notifications/summary')),
  });
  return enabled ? (summary.data?.bellCount ?? 0) : 0;
}
