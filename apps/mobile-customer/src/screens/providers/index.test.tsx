import { apiError, mockApi } from '@sernus/api-mocks';
import { messages } from '@sernus/i18n';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { Dimensions, StyleSheet } from 'react-native';

import { NO_FILTERS } from '@/utils/provider-filters';
import { providerSearch } from '@/utils/provider-search-store';
import { tokens } from '@/utils/session';
import { anAddress } from '@/utils/test-address';
import { BEKASI, JAKARTA, MASSAGE, aCard, aCategory, aResult, anArea } from '@/utils/test-catalog';
import { createTestWrapper } from '@/utils/test-providers';
import { router } from '@/utils/test-router';
import { server } from '@/utils/test-server';

import { ProvidersScreen } from './index';

jest.mock('expo-router', () => jest.requireActual<typeof import('@/utils/test-router')>('@/utils/test-router').expoRouter);

const copy = messages.en.customer.providers;
const gate = messages.en.customer.gate;
const home = anAddress();

/** Each search the screen made, as its query string. */
let searches: URLSearchParams[] = [];

const catalog = () => [
  mockApi.get('/categories', [aCategory(), aCategory({ id: MASSAGE, slug: 'massage', name: { en: 'Massage' } }), aCategory({ id: '0190a000-0000-7000-8000-0000000000c9', slug: 'old', name: { en: 'Old' }, hidden: true })]),
  mockApi.get('/areas', [anArea(), anArea({ id: JAKARTA, slug: 'jakarta', name: { en: 'Jakarta' }, status: 'coming_soon' })]),
];

const results = (answer: (query: URLSearchParams) => ReturnType<typeof aResult> | Response) =>
  mockApi.get('/providers', ({ query }) => {
    searches.push(query);
    return answer(query);
  });

const lastSearch = () => searches.at(-1)!;

/** A time later today in Jakarta (UTC+7 all year), however late the test runs. */
const laterToday = () => {
  const now = Date.now();
  const WIB = 7 * 3600_000;
  const DAY = 86_400_000;
  const midnight = Math.floor((now + WIB) / DAY) * DAY + DAY - WIB;
  return new Date(Math.min(now + 3 * 3600_000, midnight - 1000)).toISOString();
};
const sheet = () => within(screen.getByTestId('bottom-sheet'));

beforeEach(() => {
  searches = [];
  providerSearch.reset();
});
afterEach(() => tokens.clear());

describe('ProvidersScreen, logged in with a saved address', () => {
  beforeEach(async () => {
    await tokens.write({ accessToken: 'a1', refreshToken: 'r1' });
    server.use(mockApi.get('/user/addresses', [home]), ...catalog());
  });

  it('lists providers nearest first from the default address, with label, rating, distance and price', async () => {
    server.use(
      results(() =>
        aResult(
          [
            aCard({ nextFreeSlot: laterToday() }),
            aCard({ id: '0190a000-0000-7000-8000-0000000000b2', name: 'Pesta Ceria', serviceTypes: ['quote'], fromPrice: null, available: false, rating: { average: null, count: 0 } }),
          ],
          { total: 24 },
        ),
      ),
    );
    await render(<ProvidersScreen />, { wrapper: createTestWrapper() });

    expect(await screen.findByText('24 providers near you')).toBeOnTheScreen();
    expect(screen.getByText(copy.sorts.relevance)).toBeOnTheScreen();
    expect(lastSearch().get('addressId')).toBe(home.id);
    expect(lastSearch().get('sort')).toBe('relevance');
    expect(screen.getByText('AC Teknik Jaya')).toBeOnTheScreen();
    expect(screen.getByText('4.9')).toBeOnTheScreen();
    expect(screen.getByText('· 2.8 km')).toBeOnTheScreen();
    expect(screen.getByText('From Rp\u00a0150.000')).toBeOnTheScreen();
    expect(screen.getByText(copy.label.today)).toBeOnTheScreen();
    expect(screen.getByText(copy.label.quoteOnly)).toBeOnTheScreen();
    expect(screen.getByText(copy.card.priceByQuote)).toBeOnTheScreen();
    // No rating yet: no star, just the distance.
    expect(screen.getAllByText('2.8 km')).toHaveLength(1);
    expect(screen.queryByText(copy.banner.title)).toBeNull();
  });

  it('shows skeleton cards while the first results load (Results – Loading)', async () => {
    // Every search waits on one gate, opened once the skeleton has been checked.
    let open: () => void = () => {};
    const gate = new Promise<void>((resolve) => (open = resolve));
    server.use(mockApi.get('/providers', async () => (await gate, aResult([aCard({ name: 'AC Teknik Jaya' })]))));
    await render(<ProvidersScreen />, { wrapper: createTestWrapper() });

    // Nothing for the first 300 ms, so fast loads don't flash; then the skeleton (C02 Results – Loading).
    expect(screen.queryByLabelText(messages.en.common.loading)).toBeNull();
    expect(await screen.findByLabelText(messages.en.common.loading)).toBeOnTheScreen();
    expect(screen.getAllByTestId('card-skeleton')).toHaveLength(4);

    await act(async () => open());
    expect(await screen.findByText('AC Teknik Jaya')).toBeOnTheScreen();
    expect(screen.queryByLabelText(messages.en.common.loading)).toBeNull();
  });

  it('a category chip filters the list; All shows every category; hidden categories get no chip', async () => {
    server.use(results(() => aResult([aCard()])));
    await render(<ProvidersScreen />, { wrapper: createTestWrapper() });
    await screen.findByText('AC Teknik Jaya');
    expect(screen.queryByRole('radio', { name: 'Old' })).toBeNull();

    await fireEvent.press(screen.getByRole('radio', { name: 'Massage' }));
    await waitFor(() => expect(lastSearch().get('categoryId')).toBe(MASSAGE));
    expect(screen.getByRole('radio', { name: 'Massage' })).toBeChecked();

    await fireEvent.press(screen.getByRole('radio', { name: copy.all }));
    await waitFor(() => expect(lastSearch().get('categoryId')).toBeNull());
  });

  it('shows the search text, and the search bar opens Search', async () => {
    providerSearch.setQuery('AC service');
    server.use(results(() => aResult([aCard()], { total: 8 })));
    await render(<ProvidersScreen />, { wrapper: createTestWrapper() });

    expect(await screen.findByText('8 providers for "AC service"')).toBeOnTheScreen();
    expect(lastSearch().get('q')).toBe('AC service');
    await fireEvent.press(screen.getByRole('button', { name: copy.openSearch }));
    expect(router.push).toHaveBeenCalledWith('/search');
  });

  it('the filter sheet: sort, availability and distance, with the count of matches on its button', async () => {
    server.use(results((q) => aResult([aCard()], { total: q.get('when') === 'today' ? 3 : 8 })));
    await render(<ProvidersScreen />, { wrapper: createTestWrapper() });
    await screen.findByText('AC Teknik Jaya');

    await fireEvent.press(screen.getByRole('button', { name: copy.filters }));
    expect(sheet().getByText('Show 8 providers')).toBeOnTheScreen();
    expect(sheet().getByText('From Home')).toBeOnTheScreen();
    await fireEvent.press(sheet().getByRole('radio', { name: copy.sorts.rating }));
    await fireEvent.press(sheet().getByRole('radio', { name: copy.sheet.when.today }));
    await fireEvent.press(sheet().getByRole('radio', { name: '5 km' }));
    expect(await sheet().findByText('Show 3 providers')).toBeOnTheScreen();
    await fireEvent.press(sheet().getByRole('button', { name: 'Show 3 providers' }));

    expect(screen.queryByTestId('bottom-sheet')).toBeNull();
    await waitFor(() => expect([lastSearch().get('sort'), lastSearch().get('when'), lastSearch().get('maxKm')]).toEqual(['rating', 'today', '5']));
    expect(screen.getByRole('button', { name: 'Filters, 2 on' })).toBeOnTheScreen();
    expect(screen.getByText(copy.sorts.rating)).toBeOnTheScreen();
  });

  it('the sheet changes only its draft until Show: Clear all leaves the list as it was', async () => {
    providerSearch.setFilters({ ...NO_FILTERS, sort: 'price' });
    server.use(results(() => aResult([aCard()])));
    await render(<ProvidersScreen />, { wrapper: createTestWrapper() });
    await screen.findByText('AC Teknik Jaya');

    await fireEvent.press(screen.getByRole('button', { name: copy.filters }));
    expect(sheet().getByRole('radio', { name: copy.sorts.price })).toBeChecked();
    await fireEvent.press(sheet().getByRole('button', { name: copy.sheet.clearAll }));
    expect(sheet().getByRole('radio', { name: copy.sorts.relevance })).toBeChecked();
    expect(providerSearch.get().filters.sort).toBe('price');
  });

  it('on a small phone the filter list scrolls inside the sheet, leaving room for the title and Show', async () => {
    const window = Dimensions.get('window');
    await act(async () => Dimensions.set({ window: { ...window, height: 640 } }));
    try {
      server.use(results(() => aResult([aCard()])));
      await render(<ProvidersScreen />, { wrapper: createTestWrapper() });
      await screen.findByText('AC Teknik Jaya');
      await fireEvent.press(screen.getByRole('button', { name: copy.filters }));

      const { maxHeight } = StyleSheet.flatten(sheet().getByTestId('filter-list').props.style);
      expect(maxHeight).toBeLessThanOrEqual(640 - 220);
      // It opens fully, not half-way with Show below the screen.
      expect(screen.getByTestId('bottom-sheet').props.snapPoints).toEqual(['full']);
    } finally {
      await act(async () => Dimensions.set({ window }));
    }
  });

  it('each time the sheet opens it starts from the list’s filters', async () => {
    server.use(results(() => aResult([aCard()])));
    await render(<ProvidersScreen />, { wrapper: createTestWrapper() });
    await screen.findByText('AC Teknik Jaya');

    await fireEvent.press(screen.getByRole('button', { name: copy.filters }));
    await fireEvent.press(sheet().getByRole('radio', { name: copy.sorts.price }));
    await fireEvent.press(sheet().getByRole('button', { name: 'Show 1 provider' }));
    // Changed elsewhere meanwhile (a Home category tile).
    await act(() => providerSearch.startFresh({ categoryId: null }));

    await fireEvent.press(screen.getByRole('button', { name: copy.filters }));
    expect(sheet().getByRole('radio', { name: copy.sorts.relevance })).toBeChecked();
  });

  it('a provider with nothing free is greyed (never hidden); quote-only ones are not', async () => {
    server.use(
      results(() =>
        aResult([
          aCard({ available: false, freeInWindow: { count: 0, first: null } }),
          aCard({ id: '0190a000-0000-7000-8000-0000000000b2', name: 'Pesta Ceria', serviceTypes: ['quote'], fromPrice: null, available: false }),
        ]),
      ),
    );
    await render(<ProvidersScreen />, { wrapper: createTestWrapper() });

    expect(await screen.findByRole('button', { name: `AC Teknik Jaya, AC, ${copy.label.full}` })).toHaveStyle({ opacity: 0.55 });
    expect(screen.getByRole('button', { name: `Pesta Ceria, AC, ${copy.label.quoteOnly}` })).not.toHaveStyle({ opacity: 0.55 });
  });

  it('Pick a date opens the date picker for the next 30 days; the date shows as a removable chip and sorts by earliest', async () => {
    server.use(results(() => aResult([aCard({ freeInWindow: { count: 3, first: '2026-11-21T03:30:00.000Z' } })])));
    await render(<ProvidersScreen />, { wrapper: createTestWrapper() });
    await screen.findByText('AC Teknik Jaya');

    await fireEvent.press(screen.getByRole('button', { name: copy.filters }));
    await fireEvent.press(sheet().getByRole('radio', { name: copy.sheet.when.pick }));
    const picker = screen.getByTestId('date-picker');
    const { minimumDate, maximumDate } = picker.props as { minimumDate: Date; maximumDate: Date };
    expect(Math.round((maximumDate.getTime() - minimumDate.getTime()) / 86_400_000)).toBe(29);
    await fireEvent(picker, 'valueChange', {}, new Date(2026, 10, 21));
    expect(screen.queryByTestId('date-picker')).toBeNull();
    expect(sheet().getByRole('radio', { name: 'Sat 21 Nov' })).toBeChecked();
    expect(sheet().getByRole('radio', { name: copy.sorts.earliest })).toBeChecked();
    await fireEvent.press(sheet().getByRole('button', { name: 'Show 1 provider' }));

    await waitFor(() => expect([lastSearch().get('when'), lastSearch().get('sort')]).toEqual(['2026-11-21', 'earliest']));
    expect(screen.getByText('3 slots')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Remove Sat 21 Nov' }));
    await waitFor(() => expect(lastSearch().get('when')).toBeNull());
  });

  it('cities: Bekasi can be picked, the rest are coming soon; the city shows as a removable chip', async () => {
    server.use(results(() => aResult([aCard()], { total: 8 })));
    await render(<ProvidersScreen />, { wrapper: createTestWrapper() });
    await screen.findByText('AC Teknik Jaya');

    await fireEvent.press(screen.getByRole('button', { name: copy.filters }));
    expect(sheet().getByRole('checkbox', { name: 'Jakarta, coming soon' })).toBeDisabled();
    await fireEvent.press(sheet().getByRole('checkbox', { name: 'Bekasi' }));
    await fireEvent.press(sheet().getByRole('button', { name: 'Show 8 providers' }));

    expect(await screen.findByText('8 providers in Bekasi')).toBeOnTheScreen();
    expect(lastSearch().get('areaIds')).toBe(BEKASI);
    await fireEvent.press(screen.getByRole('button', { name: 'Remove Bekasi' }));
    await waitFor(() => expect(lastSearch().get('areaIds')).toBeNull());
  });

  it('the heart saves a provider', async () => {
    const saved = jest.fn();
    server.use(
      results(() => aResult([aCard()])),
      mockApi.put('/providers/{id}/saved', ({ params }) => {
        saved(params.id);
        return undefined;
      }),
    );
    await render(<ProvidersScreen />, { wrapper: createTestWrapper() });

    await fireEvent.press(await screen.findByRole('button', { name: 'Save AC Teknik Jaya' }));
    await waitFor(() => expect(saved).toHaveBeenCalledWith(aCard().id));
  });

  it('a card opens the provider profile', async () => {
    server.use(results(() => aResult([aCard()])));
    await render(<ProvidersScreen />, { wrapper: createTestWrapper() });

    await fireEvent.press(await screen.findByText('AC Teknik Jaya'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/provider/[id]', params: { id: aCard().id } });
  });

  it('no results for the search: tips, categories and Clear search', async () => {
    providerSearch.setQuery('aquarium cleaning');
    server.use(results(() => aResult([])));
    await render(<ProvidersScreen />, { wrapper: createTestWrapper() });

    expect(await screen.findByText('No results for “aquarium cleaning”')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: copy.noResults.clear }));
    expect(providerSearch.get().q).toBe('');
  });

  it('a category under no results starts a list for it', async () => {
    providerSearch.setQuery('aquarium cleaning');
    server.use(results(() => aResult([])));
    await render(<ProvidersScreen />, { wrapper: createTestWrapper() });
    await screen.findByText(copy.noResults.browse);

    await fireEvent.press(screen.getAllByRole('radio', { name: 'Massage' }).at(-1)!);
    expect(providerSearch.get()).toEqual({ q: '', filters: { ...NO_FILTERS, categoryId: MASSAGE } });
  });

  it('no providers match the filters: Clear filters', async () => {
    providerSearch.setFilters({ ...NO_FILTERS, when: 'today', maxKm: 5 });
    server.use(results(() => aResult([])));
    await render(<ProvidersScreen />, { wrapper: createTestWrapper() });

    expect(await screen.findByText(copy.noMatch.title)).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: copy.noMatch.clear }));
    expect(providerSearch.get().filters).toEqual(NO_FILTERS);
  });

  it('a failed search offers Try again', async () => {
    let fail = true;
    server.use(results(() => (fail ? apiError(500, 'INTERNAL') : aResult([aCard()]))));
    await render(<ProvidersScreen />, { wrapper: createTestWrapper() });

    expect(await screen.findByText(copy.loadFailed)).toBeOnTheScreen();
    fail = false;
    await fireEvent.press(screen.getByRole('button', { name: messages.en.common.auth.reset.tryAgain }));
    expect(await screen.findByText('AC Teknik Jaya')).toBeOnTheScreen();
  });
});

describe('ProvidersScreen, as a guest', () => {
  beforeEach(() => server.use(...catalog()));

  it('asks to add an address or filter by city, and cards say Distance unknown', async () => {
    server.use(results(() => aResult([aCard({ distanceMeters: null })])));
    await render(<ProvidersScreen />, { wrapper: createTestWrapper() });

    expect(await screen.findByText(copy.banner.title)).toBeOnTheScreen();
    // No address to measure from: the list is A–Z, and the line says so (C02 Results – No address or city).
    expect(screen.getByText(copy.sortAlphabetical)).toBeOnTheScreen();
    expect(screen.queryByText(copy.sorts.relevance)).toBeNull();
    expect(screen.getByText('· Distance unknown')).toBeOnTheScreen();
    expect(lastSearch().get('addressId')).toBeNull();
    // The location button reads the same; this is the banner's.
    const [, bannerAction] = screen.getAllByRole('button', { name: copy.banner.action });
    await fireEvent.press(bannerAction!);
    expect(router.push).toHaveBeenCalledWith('/log-in');
  });

  it('a city filter is enough: no banner', async () => {
    providerSearch.setFilters({ ...NO_FILTERS, areaIds: [BEKASI] });
    server.use(results(() => aResult([aCard({ distanceMeters: null })], { total: 8 })));
    await render(<ProvidersScreen />, { wrapper: createTestWrapper() });

    expect(await screen.findByText('8 providers in Bekasi')).toBeOnTheScreen();
    expect(screen.queryByText(copy.banner.title)).toBeNull();
    // Still no address to measure from, so the API's order is A–Z.
    expect(screen.getByText(copy.sortAlphabetical)).toBeOnTheScreen();
  });

  it('the location button reads Add address and opens log in', async () => {
    server.use(results(() => aResult([aCard()])));
    await render(<ProvidersScreen />, { wrapper: createTestWrapper() });
    await screen.findByText('AC Teknik Jaya');

    await fireEvent.press(screen.getAllByRole('button', { name: copy.location.add })[0]!);
    expect(router.push).toHaveBeenCalledWith('/log-in');
  });

  it('the heart asks a guest to log in', async () => {
    server.use(results(() => aResult([aCard()])));
    await render(<ProvidersScreen />, { wrapper: createTestWrapper() });

    await fireEvent.press(await screen.findByRole('button', { name: 'Save AC Teknik Jaya' }));
    expect(sheet().getByText(gate.saveTitle)).toBeOnTheScreen();
    expect(sheet().getByText('Log in or create an account to keep AC Teknik Jaya in your saved providers. It only takes a minute.')).toBeOnTheScreen();
    await fireEvent.press(sheet().getByRole('button', { name: gate.createAccount }));
    expect(router.push).toHaveBeenCalledWith('/sign-up');
  });

  it('the distance needs an address', async () => {
    server.use(results(() => aResult([aCard()])));
    await render(<ProvidersScreen />, { wrapper: createTestWrapper() });
    await screen.findByText('AC Teknik Jaya');

    await fireEvent.press(screen.getByRole('button', { name: copy.filters }));
    expect(sheet().getByRole('radio', { name: '5 km' })).toBeDisabled();
    expect(sheet().getByText(copy.sheet.distanceNeedsAddress)).toBeOnTheScreen();
  });
});
