import { useQuery } from '@tanstack/react-query';

import { api } from '@/utils/api';
import { unwrap } from '@/utils/api-error';
import { bookingKeys } from '@/utils/query-keys';

import { useNotificationSummary } from './use-notifications';

/** The soonest booking in a My Bookings tab, or null. */
const soonest = async (tab: 'active' | 'payment_due') => unwrap(await api.GET('/bookings', { params: { query: { tab, limit: 1 } } })).items[0] ?? null;

/**
 * Home's "Your active booking", one card: a booking the customer has to pay (Finished, or a quote's
 * Deposit due) first, else the soonest from Pending to On progress, or null (owner decided 2027-01-01). Off for guests.
 */
export function useActiveBooking({ enabled }: { enabled: boolean }) {
  return useQuery({
    queryKey: bookingKeys.active,
    enabled,
    queryFn: async () => {
      const [toPay, active] = await Promise.all([soonest('payment_due'), soonest('active')]);
      return toPay ?? active;
    },
  });
}

/** The bell's unread count (`GET /notifications/summary`); 0 for guests and while loading. */
export function useBellCount({ enabled }: { enabled: boolean }): number {
  const summary = useNotificationSummary({ enabled });
  return enabled ? (summary.data?.bellCount ?? 0) : 0;
}
