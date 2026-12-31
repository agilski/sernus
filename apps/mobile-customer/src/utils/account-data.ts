import AsyncStorage from '@react-native-async-storage/async-storage';
import { dismissAllNotificationsAsync } from 'expo-notifications';

import { providerSearch } from './provider-search-store';
import { startPushDrop } from './push-drop';
import { clearRecentSearches } from './recent-searches';

/** The address the location button picked; only its id is kept on the phone. */
export const PICKED_ADDRESS_KEY = 'sernus.pickedAddressId';

/**
 * What the app keeps on the phone for whoever uses it: recent searches, the Providers tab's
 * remembered filters and the picked address. Forgotten when the account leaves the phone (sign-out,
 * account deletion, a session the server ended, sign-in over another account), so the next person
 * doesn't see them. Shown pushes are cleared too, and the phone's push token dropped (retried until it
 * goes through): if the log out never reached the server, its row then points at a dead token.
 */
export async function forgetAccountData(): Promise<void> {
  await Promise.all([clearRecentSearches(), providerSearch.forget(), AsyncStorage.removeItem(PICKED_ADDRESS_KEY), forgetPush()]);
}

async function forgetPush(): Promise<void> {
  // The drop runs on in the background (it needs the network); a failed one is retried (push-drop.ts).
  await Promise.allSettled([dismissAllNotificationsAsync(), startPushDrop()]);
}
