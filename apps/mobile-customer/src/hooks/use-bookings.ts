import type { BookingTab, CustomerBookingsQuery } from '@sernus/contracts';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';

import { api } from '@/utils/api';
import { unwrap } from '@/utils/api-error';
import { bookingKeys } from '@/utils/query-keys';

type PastFilter = CustomerBookingsQuery['filter'];

/** One My Bookings tab (C04), a page at a time: `items` is every page loaded so far, in order. */
export function useBookingList(tab: BookingTab, filter: PastFilter) {
  const query = useInfiniteQuery({
    queryKey: bookingKeys.list(tab, filter),
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }) => unwrap(await api.GET('/bookings', { params: { query: { tab, filter, limit: 20, ...(pageParam ? { cursor: pageParam } : {}) } } })),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  return { ...query, items: query.data?.pages.flatMap((p) => p.items) ?? [] };
}

/** The tab and chip counts; the Payment due dot shows while `paymentDue` > 0. */
export function useBookingCounts() {
  return useQuery({
    queryKey: bookingKeys.counts,
    queryFn: async () => unwrap(await api.GET('/bookings/counts')),
  });
}
