import { useAuth } from '@sernus/mobile-core';
import type { CustomerTab } from '@sernus/contracts';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { api } from '@/utils/api';
import { unwrap } from '@/utils/api-error';
import { notificationKeys } from '@/utils/query-keys';

/** The bell count and the tab dots (`GET /notifications/summary`); nothing is asked while `enabled` is off. */
export function useNotificationSummary({ enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({ queryKey: notificationKeys.summary, enabled, queryFn: async () => unwrap(await api.GET('/notifications/summary')) });
}

/** C05: the customer's lines, newest first, a page at a time. */
export function useNotifications() {
  const query = useInfiniteQuery({
    queryKey: notificationKeys.list,
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }) => unwrap(await api.GET('/notifications', { params: { query: pageParam ? { cursor: pageParam } : {} } })),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  return { ...query, items: query.data?.pages.flatMap((p) => p.items) ?? [] };
}

/** Opening a line (or its push) marks it read; the bell and the list follow. */
export function useMarkNotificationsRead() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (ids: string[]) => unwrap(await api.POST('/notifications/read', { body: { ids } })),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: notificationKeys.summary });
      void queryClient.invalidateQueries({ queryKey: notificationKeys.list });
    },
  });
}

/** A tab was opened: its dot clears (product.md → Notifications, menu dots). */
export function useMarkTabSeen() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (tab: CustomerTab) => unwrap(await api.POST('/notifications/tabs/{tab}/seen', { params: { path: { tab } } })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: notificationKeys.summary }),
  });
}

/** The Bookings tab's dot: something about bookings arrived since the tab was last opened. */
export function useBookingsTabDot(): boolean {
  const { status } = useAuth();
  const summary = useNotificationSummary({ enabled: status === 'signedIn' });
  return status === 'signedIn' && summary.data?.dots.bookings === true;
}
