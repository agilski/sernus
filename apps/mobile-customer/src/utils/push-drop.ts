import AsyncStorage from '@react-native-async-storage/async-storage';
import { unregisterForNotificationsAsync } from 'expo-notifications';

/** Set while the phone's push token still has to be dropped (a flag only, nothing about the account). */
export const PUSH_DROP_KEY = 'sernus.pushDropPending';

let running: Promise<void> | null = null;

/**
 * Drops the phone's push token when the account leaves the phone. Android needs the network for it,
 * so a failed drop is remembered and `retryPushDrop` finishes it (on start and when back online).
 */
export async function dropPushToken(): Promise<void> {
  const drop = (async () => {
    await AsyncStorage.setItem(PUSH_DROP_KEY, '1');
    await unregisterForNotificationsAsync();
    await AsyncStorage.removeItem(PUSH_DROP_KEY);
  })();
  running = drop;
  try {
    await drop;
  } finally {
    if (running === drop) running = null;
  }
}

export async function retryPushDrop(): Promise<void> {
  if (await AsyncStorage.getItem(PUSH_DROP_KEY)) await dropPushToken();
}

/** Resolves once no drop is running, so a late drop can't delete the token the next log in registers. */
export async function pushDropSettled(): Promise<void> {
  await running?.catch(() => undefined);
}
