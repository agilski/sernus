import AsyncStorage from '@react-native-async-storage/async-storage';
import { unregisterForNotificationsAsync } from 'expo-notifications';

/** Set while the phone's push token still has to be dropped (a flag only, nothing about the account). */
export const PUSH_DROP_KEY = 'sernus.pushDropPending';

let running: Promise<void> | null = null;

/** Runs one step of a drop after any step before it, and keeps it as the running one until it settles. */
function track(step: () => Promise<void>): Promise<void> {
  const before = running;
  const drop = (async () => {
    await before?.catch(() => undefined);
    await step();
  })();
  running = drop;
  void drop
    .catch(() => undefined)
    .finally(() => {
      if (running === drop) running = null;
    });
  return drop;
}

/** One attempt; the flag is cleared only once the token is gone. */
async function unregister(): Promise<void> {
  await unregisterForNotificationsAsync();
  await AsyncStorage.removeItem(PUSH_DROP_KEY);
}

/**
 * Log out's step: marks the drop and starts it without waiting, because Android needs the network
 * for it and log out must never hang. A failed drop stays marked for `retryPushDrop`.
 */
export async function startPushDrop(): Promise<void> {
  await AsyncStorage.setItem(PUSH_DROP_KEY, '1');
  void track(unregister).catch(() => undefined);
}

/** Marks the drop and waits for it (throws when it fails; it stays marked). */
export function dropPushToken(): Promise<void> {
  return track(async () => {
    await AsyncStorage.setItem(PUSH_DROP_KEY, '1');
    await unregister();
  });
}

/** Finishes a drop that failed earlier (on start, when back online, before registering). */
export function retryPushDrop(): Promise<void> {
  return track(async () => {
    if (await AsyncStorage.getItem(PUSH_DROP_KEY)) await unregister();
  });
}

/** Resolves once no drop is running, so a late drop can't delete the token the next log in registers. */
export async function pushDropSettled(): Promise<void> {
  await running?.catch(() => undefined);
}
