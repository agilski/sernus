import AsyncStorage from '@react-native-async-storage/async-storage';

import { NO_FILTERS } from './provider-filters';
import { AC, BEKASI, MASSAGE } from './test-catalog';
import { providerSearch } from './provider-search-store';

beforeEach(async () => {
  await AsyncStorage.clear();
  providerSearch.reset();
});

describe('the Providers tab search', () => {
  it('keeps the last category and filters on the phone, but not the When (dates go stale)', async () => {
    providerSearch.setFilters({ ...NO_FILTERS, categoryId: AC, areaIds: [BEKASI], when: 'today', timeOfDay: 'morning', sort: 'price', maxKm: 10 });
    providerSearch.setQuery('AC service');
    await providerSearch.saved();

    providerSearch.reset();
    await providerSearch.restore();

    expect(providerSearch.get()).toEqual({ q: '', filters: { ...NO_FILTERS, categoryId: AC, areaIds: [BEKASI], timeOfDay: 'morning', sort: 'price', maxKm: 10 } });
  });

  it('a Home category tile starts a fresh list', () => {
    providerSearch.setFilters({ ...NO_FILTERS, maxKm: 5, when: 'today' });
    providerSearch.setQuery('stove');
    providerSearch.startFresh({ categoryId: MASSAGE });
    expect(providerSearch.get()).toEqual({ q: '', filters: { ...NO_FILTERS, categoryId: MASSAGE } });
  });

  it('Home’s See all starts a fresh list sorted by Highest rating', () => {
    providerSearch.setFilters({ ...NO_FILTERS, categoryId: AC, maxKm: 5 });
    providerSearch.startFresh({ categoryId: null, sort: 'rating' });
    expect(providerSearch.get()).toEqual({ q: '', filters: { ...NO_FILTERS, sort: 'rating' } });
  });

  it('ignores a broken stored value', async () => {
    await AsyncStorage.setItem('sernus.providerFilters', '{"maxKm": 7}');
    await providerSearch.restore();
    expect(providerSearch.get().filters).toEqual(NO_FILTERS);
  });

  it('tells subscribers about changes', () => {
    const seen = jest.fn();
    const stop = providerSearch.subscribe(seen);
    providerSearch.setQuery('AC');
    stop();
    providerSearch.setQuery('stove');
    expect(seen).toHaveBeenCalledTimes(1);
  });
});
