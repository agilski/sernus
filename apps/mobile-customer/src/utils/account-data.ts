import AsyncStorage from '@react-native-async-storage/async-storage';

import { providerSearch } from './provider-search-store';
import { clearRecentSearches } from './recent-searches';

/** The address the location button picked; only its id is kept on the phone. */
export const PICKED_ADDRESS_KEY = 'sernus.pickedAddressId';

/**
 * What the app keeps on the phone for whoever uses it: recent searches, the Providers tab's
 * remembered filters and the picked address. Forgotten when the account leaves the phone (sign-out,
 * account deletion, a session the server ended, sign-in over another account), so the next person
 * doesn't see them.
 */
export async function forgetAccountData(): Promise<void> {
  await Promise.all([clearRecentSearches(), providerSearch.forget(), AsyncStorage.removeItem(PICKED_ADDRESS_KEY)]);
}
