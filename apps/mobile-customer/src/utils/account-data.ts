import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory, Paths } from 'expo-file-system';
import { Image } from 'expo-image';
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
 * doesn't see them. Payment receipts the file picker left in the cache and the image caches are deleted. Shown pushes are cleared too, and the phone's push token dropped (retried until it
 * goes through): if the log out never reached the server, its row then points at a dead token.
 */
export async function forgetAccountData(): Promise<void> {
  forgetPickedFiles();
  await Promise.all([clearRecentSearches(), providerSearch.forget(), AsyncStorage.removeItem(PICKED_ADDRESS_KEY), forgetPush(), forgetImages()]);
}

/** Photos the app showed (booking photos, work evidence, the customer's receipts), cached by expo-image. */
async function forgetImages(): Promise<void> {
  await Promise.allSettled([Image.clearDiskCache(), Image.clearMemoryCache()]);
}

/** Receipts the document picker copied into the cache and a crash or a closed app left behind (payment proofs). */
function forgetPickedFiles(): void {
  try {
    const folder = new Directory(Paths.cache, 'DocumentPicker');
    if (folder.exists) folder.delete();
  } catch {
    // Nothing there, or the phone refused: the system clears the cache in time anyway.
  }
}

async function forgetPush(): Promise<void> {
  // The drop runs on in the background (it needs the network); a failed one is retried (push-drop.ts).
  await Promise.allSettled([dismissAllNotificationsAsync(), startPushDrop()]);
}
