import { createOutbox } from '@sernus/mobile-core';
import { appStorage, expoCipher, secureStore } from '@sernus/mobile-core/expo';
import { focusManager, onlineManager, QueryClient } from '@tanstack/react-query';
import * as Network from 'expo-network';
import { AppState, Platform } from 'react-native';

import { tokens } from '@/utils/session';

export const queryClient = new QueryClient();

/** Writes made offline, kept encrypted on the phone until they are sent (PersistQueryClientProvider). */
export const outbox = createOutbox({ storage: appStorage, secure: secureStore, cipher: expoCipher, session: tokens });

/** Tells TanStack Query when the phone has signal (paused writes resume) and when the app is in front (refetch). */
export function connectQueryClientToPhone(): () => void {
  onlineManager.setEventListener((setOnline) => {
    const subscription = Network.addNetworkStateListener((state) => setOnline(state.isConnected !== false && state.isInternetReachable !== false));
    return () => subscription.remove();
  });
  const appState = AppState.addEventListener('change', (status) => {
    if (Platform.OS !== 'web') focusManager.setFocused(status === 'active');
  });
  return () => appState.remove();
}
