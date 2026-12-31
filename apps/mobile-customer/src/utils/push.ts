import { AndroidImportance, getDevicePushTokenAsync, getPermissionsAsync, requestPermissionsAsync, setNotificationChannelAsync } from 'expo-notifications';
import { Platform } from 'react-native';

import { api } from './api';
import { unwrap } from './api-error';

/** The Android channels the API sends each topic to (PushData's channelId); the customer has no team channel. */
export const PUSH_CHANNELS = ['bookings_quotes', 'payments', 'chat', 'news'] as const;
export type PushChannel = (typeof PUSH_CHANNELS)[number];

/** Android shows a channel's name in its settings; news is the only quiet one. */
export async function createPushChannels(nameOf: (channel: PushChannel) => string): Promise<void> {
  if (Platform.OS !== 'android') return;
  for (const channel of PUSH_CHANNELS) {
    const importance = channel === 'news' ? AndroidImportance.DEFAULT : AndroidImportance.HIGH;
    await setNotificationChannelAsync(channel, { name: nameOf(channel), importance });
  }
}

export type PushRegistration = 'registered' | 'denied' | 'unavailable';

/**
 * Sends this phone's push token to the API. Asks for the permission only when `ask` is on (right after
 * log in or sign up, owner decided 2027-02-15) and Android will still show the prompt. Without the
 * Firebase file in the build there is no token: push is skipped quietly and the in-app list still works.
 */
export async function registerForPush({ ask }: { ask: boolean }): Promise<PushRegistration> {
  let permission = await getPermissionsAsync();
  if (!permission.granted && ask && permission.canAskAgain) permission = await requestPermissionsAsync();
  if (!permission.granted) return 'denied';
  let token: string;
  try {
    token = String((await getDevicePushTokenAsync()).data);
  } catch {
    return 'unavailable';
  }
  await sendPushToken(token);
  return 'registered';
}

/** Also used when the phone's token changes. Log out removes it on the server. */
export async function sendPushToken(token: string): Promise<void> {
  unwrap(await api.PUT('/user/push-token', { body: { token, platform: Platform.OS === 'ios' ? 'ios' : 'android' } }));
}
