import type { Realtime } from '@sernus/api-client/realtime';
import { useAuth } from '@sernus/mobile-core';
import type { QueryClient } from '@tanstack/react-query';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';

import { createAppRealtime } from '@/utils/realtime';

const RealtimeContext = createContext<Realtime | null>(null);

/**
 * The app's one socket: open while signed in with the app in the foreground, closed otherwise (so
 * pushes reach the phone). Its events update the cache in one place (utils/realtime.ts).
 */
export function RealtimeProvider({ queryClient, children }: { queryClient: QueryClient; children: ReactNode }) {
  const { status } = useAuth();
  const [realtime] = useState(() => createAppRealtime(queryClient));

  useEffect(() => {
    if (status !== 'signedIn') return;
    // Closed only in the background: `inactive` is a passing state, and the first state can read `unknown`.
    const follow = (state: string | null | undefined) => (state === 'background' ? realtime.disconnect() : realtime.connect());
    follow(AppState.currentState);
    const subscription = AppState.addEventListener('change', follow);
    return () => {
      subscription.remove();
      realtime.disconnect();
    };
  }, [status, realtime]);

  return <RealtimeContext.Provider value={realtime}>{children}</RealtimeContext.Provider>;
}

/** The app's socket, to follow one booking's live events (`watchBooking`). */
export const useRealtime = (): Realtime | null => useContext(RealtimeContext);
