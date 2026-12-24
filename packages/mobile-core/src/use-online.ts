import { onlineManager } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';

/**
 * Whether the phone has signal, as TanStack Query sees it (each app feeds it from expo-network): writes
 * made while false wait in the outbox. For the "Waiting for connection" bar and queued chips.
 */
export const useOnline = (): boolean =>
  useSyncExternalStore(
    (onChange) => onlineManager.subscribe(onChange),
    () => onlineManager.isOnline(),
  );
