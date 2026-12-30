import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';

import { useRealtime } from '@/components/realtime-provider';
import { api } from '@/utils/api';
import { unwrap } from '@/utils/api-error';
import { trackingKeys } from '@/utils/query-keys';

/** Socket points move the map; this refetch only covers a missed one. */
const SAFETY_REFETCH_MS = 60_000;

/**
 * The booking's live trip (On the way, roadmap 15.5): loaded once, then moved by the socket's
 * `tracking.location_updated` while the screen follows the booking. Off for any other status.
 */
export function useTracking(bookingId: string, { enabled }: { enabled: boolean }) {
  const realtime = useRealtime();

  useEffect(() => {
    if (!enabled || !realtime) return;
    void realtime.watchBooking(bookingId);
    return () => void realtime.unwatchBooking(bookingId);
  }, [enabled, realtime, bookingId]);

  return useQuery({
    queryKey: trackingKeys.detail(bookingId),
    enabled,
    refetchInterval: SAFETY_REFETCH_MS,
    queryFn: async () => unwrap(await api.GET('/bookings/{id}/tracking', { params: { path: { id: bookingId } } })),
  });
}
