import { useQuery } from '@tanstack/react-query';

import { api } from '@/utils/api';
import { unwrap } from '@/utils/api-error';
import { bookingKeys } from '@/utils/query-keys';

import { useNotificationSummary } from './use-notifications';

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
  const summary = useNotificationSummary({ enabled });
  return enabled ? (summary.data?.bellCount ?? 0) : 0;
}
