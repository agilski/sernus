import AsyncStorage from '@react-native-async-storage/async-storage';

import { MAX_RECENT_SEARCHES, clearRecentSearches, loadRecentSearches, rememberSearch } from './recent-searches';

beforeEach(() => AsyncStorage.clear());

describe('recent searches', () => {
  it('keeps the newest first, once each (any case), trimmed', async () => {
    await rememberSearch('Stove installation');
    await rememberSearch('  AC service ');
    await rememberSearch('stove INSTALLATION');
    expect(await loadRecentSearches()).toEqual(['stove INSTALLATION', 'AC service']);
  });

  it(`keeps only the last ${MAX_RECENT_SEARCHES}, and ignores blank searches`, async () => {
    for (const q of ['a', 'b', 'c', 'd', 'e', 'f', '   ']) await rememberSearch(q);
    expect(await loadRecentSearches()).toEqual(['f', 'e', 'd', 'c', 'b']);
  });

  it('Clear forgets them', async () => {
    await rememberSearch('AC service');
    await clearRecentSearches();
    expect(await loadRecentSearches()).toEqual([]);
  });

  it('starts empty, and survives a broken stored value', async () => {
    expect(await loadRecentSearches()).toEqual([]);
    await AsyncStorage.setItem('sernus.recentSearches', '{oops');
    expect(await loadRecentSearches()).toEqual([]);
  });
});
