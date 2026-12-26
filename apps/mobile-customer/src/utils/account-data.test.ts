import AsyncStorage from '@react-native-async-storage/async-storage';

import { forgetAccountData } from './account-data';
import { NO_FILTERS } from './provider-filters';
import { providerSearch } from './provider-search-store';
import { loadRecentSearches, rememberSearch } from './recent-searches';
import { AC } from './test-catalog';

beforeEach(() => AsyncStorage.clear());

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
});
