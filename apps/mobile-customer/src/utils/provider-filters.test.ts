import { NO_FILTERS, filterCount, localDateOf, pickWhen, pickableDates, searchQuery, sortOf, toggleArea } from './provider-filters';

describe('provider filters', () => {
  it('sorts nearest first by default, and by earliest free slot once a When is picked', () => {
    expect(sortOf(NO_FILTERS)).toBe('relevance');
    expect(sortOf({ ...NO_FILTERS, when: 'today' })).toBe('earliest');
    expect(sortOf({ ...NO_FILTERS, when: 'today', sort: 'rating' })).toBe('rating');
  });

  it('picking a date selects Earliest available; Today, Tomorrow and the weekend keep the chosen sort', () => {
    const rated = { ...NO_FILTERS, sort: 'rating' as const };
    expect(pickWhen(rated, '2026-11-21')).toEqual({ ...rated, when: '2026-11-21', sort: 'earliest' });
    expect(pickWhen(rated, 'tomorrow')).toEqual({ ...rated, when: 'tomorrow' });
    expect(pickWhen({ ...rated, when: 'today' }, null)).toEqual(rated);
  });

  it('counts each filter the sheet sets, but not the sort', () => {
    expect(filterCount(NO_FILTERS)).toBe(0);
    expect(filterCount({ ...NO_FILTERS, sort: 'price' })).toBe(0);
    expect(filterCount({ ...NO_FILTERS, categoryId: 'ac' })).toBe(1);
    expect(filterCount({ ...NO_FILTERS, areaIds: ['bekasi', 'bogor'] })).toBe(1);
    expect(filterCount({ categoryId: 'ac', areaIds: ['bekasi'], when: 'today', timeOfDay: 'morning', sort: 'rating', maxKm: 5 })).toBe(5);
  });

  it('picks and unpicks a city', () => {
    const one = toggleArea(NO_FILTERS, 'bekasi');
    expect(one.areaIds).toEqual(['bekasi']);
    expect(toggleArea(one, 'bekasi').areaIds).toEqual([]);
  });

  it('asks the API only for what is set', () => {
    expect(searchQuery(NO_FILTERS, { q: '', addressId: null })).toEqual({ sort: 'relevance' });
    expect(
      searchQuery({ categoryId: 'ac', areaIds: ['bekasi', 'bogor'], when: '2026-11-21', timeOfDay: 'morning', sort: 'earliest', maxKm: 5 }, { q: ' AC service ', addressId: 'home' }),
    ).toEqual({ categoryId: 'ac', areaIds: 'bekasi,bogor', when: '2026-11-21', timeOfDay: 'morning', sort: 'earliest', maxKm: 5, q: 'AC service', addressId: 'home' });
  });

  it('leaves the distance out without an address (it counts from the picked address)', () => {
    expect(searchQuery({ ...NO_FILTERS, maxKm: 10 }, { q: '', addressId: null })).toEqual({ sort: 'relevance' });
  });
});

describe('the date picker window', () => {
  it('offers today and the next 29 days (the booking horizon), as calendar dates', () => {
    const { min, max } = pickableDates(new Date(2026, 10, 21, 15, 30));
    expect([localDateOf(min), localDateOf(max)]).toEqual(['2026-11-21', '2026-12-20']);
    expect(localDateOf(new Date(2027, 0, 5))).toBe('2027-01-05');
  });
});
