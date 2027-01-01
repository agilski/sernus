import AsyncStorage from '@react-native-async-storage/async-storage';
import { Image } from 'expo-image';
import { dismissAllNotificationsAsync, unregisterForNotificationsAsync } from 'expo-notifications';

import { forgetAccountData } from './account-data';
import { NO_FILTERS } from './provider-filters';
import { providerSearch } from './provider-search-store';
import { loadRecentSearches, rememberSearch } from './recent-searches';
import { AC } from './test-catalog';

const mockFolders: { name: string; exists: boolean; deleted: boolean }[] = [];
jest.mock('expo-file-system', () => ({
  Paths: { cache: 'file:///cache/' },
  Directory: jest.fn().mockImplementation((_base: string, name: string) => {
    const folder = { name, exists: true, deleted: false, delete: () => (folder.deleted = true) };
    mockFolders.push(folder);
    return folder;
  }),
}));
jest.mock('expo-image', () => ({ Image: { clearDiskCache: jest.fn(async () => true), clearMemoryCache: jest.fn(async () => true) } }));
jest.mock('expo-notifications', () => ({ dismissAllNotificationsAsync: jest.fn(async () => undefined), unregisterForNotificationsAsync: jest.fn(async () => undefined) }));

beforeEach(() => {
  mockFolders.length = 0;
  return AsyncStorage.clear();
});

describe('forgetAccountData', () => {
  it('forgets recent searches, the remembered filters and search text, and the picked address', async () => {
    await rememberSearch('Massage at home');
    providerSearch.setFilters({ ...NO_FILTERS, categoryId: AC });
    providerSearch.setQuery('massage');
    await providerSearch.saved();
    await AsyncStorage.setItem('sernus.pickedAddressId', 'a1');

    await forgetAccountData();

    expect(await loadRecentSearches()).toEqual([]);
    expect(providerSearch.get()).toEqual({ q: '', filters: NO_FILTERS });
    expect(await AsyncStorage.getItem('sernus.providerFilters')).toBeNull();
    expect(await AsyncStorage.getItem('sernus.pickedAddressId')).toBeNull();
    // Nothing comes back on the next start.
    await providerSearch.restore();
    expect(providerSearch.get().filters).toEqual(NO_FILTERS);
  });

  it('deletes the picked files the document picker left in the cache (payment proofs)', async () => {
    await forgetAccountData();
    expect(mockFolders).toEqual([expect.objectContaining({ name: 'DocumentPicker', deleted: true })]);
  });

  it('clears the image caches (booking photos, work evidence, receipts seen in the app)', async () => {
    await forgetAccountData();
    expect(Image.clearDiskCache).toHaveBeenCalled();
    expect(Image.clearMemoryCache).toHaveBeenCalled();
  });

  it('clears shown pushes and drops the phone token, so a log out that never reached the server sends nothing more', async () => {
    await forgetAccountData();
    expect(dismissAllNotificationsAsync).toHaveBeenCalled();
    expect(unregisterForNotificationsAsync).toHaveBeenCalled();
  });

  it('still forgets the rest when push cannot be cleared', async () => {
    jest.mocked(unregisterForNotificationsAsync).mockRejectedValueOnce(new Error('no Firebase'));
    await AsyncStorage.setItem('sernus.pickedAddressId', 'a1');
    await expect(forgetAccountData()).resolves.toBeUndefined();
    expect(await AsyncStorage.getItem('sernus.pickedAddressId')).toBeNull();
  });

  it('returns without waiting for the token drop, so an offline log out never hangs', async () => {
    jest.mocked(unregisterForNotificationsAsync).mockImplementationOnce(() => new Promise<void>(() => {}));
    await expect(forgetAccountData()).resolves.toBeUndefined();
  });
});
