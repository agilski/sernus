import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';

import { useBookingsTabDot, useMarkTabSeen } from '@/hooks/use-notifications';

/** While the Bookings tab is in front and its dot is on, tell the API the tab was seen (the dot clears). */
export function useClearBookingsDot() {
  const dot = useBookingsTabDot();
  const { mutate } = useMarkTabSeen();
  useFocusEffect(
    useCallback(() => {
      if (dot) mutate('bookings');
    }, [dot, mutate]),
  );
}
