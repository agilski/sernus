import AsyncStorage from '@react-native-async-storage/async-storage';
import { mockApi } from '@sernus/api-mocks';
import { messages } from '@sernus/i18n';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { NO_FILTERS } from '@/utils/provider-filters';
import { providerSearch } from '@/utils/provider-search-store';
import { loadRecentSearches, rememberSearch } from '@/utils/recent-searches';
import { MASSAGE, aCategory } from '@/utils/test-catalog';
import { atFontScale } from '@/utils/test-font-scale';
import { createTestWrapper } from '@/utils/test-providers';
import { router } from '@/utils/test-router';
import { server } from '@/utils/test-server';

import { SearchScreen } from './index';

jest.mock('expo-router', () => jest.requireActual<typeof import('@/utils/test-router')>('@/utils/test-router').expoRouter);

const copy = messages.en.customer.search;

const categories = mockApi.get('/categories', [aCategory(), aCategory({ id: MASSAGE, slug: 'massage', name: { en: 'Massage' } })]);
const input = () => screen.getByPlaceholderText(copy.placeholder);

beforeEach(async () => {
  await AsyncStorage.clear();
  providerSearch.reset();
});

describe('SearchScreen', () => {
  it('before typing: recent searches (Clear forgets them) and categories', async () => {
    await rememberSearch('Massage at home');
    await rememberSearch('Stove installation');
    server.use(categories);
    await render(<SearchScreen />, { wrapper: createTestWrapper() });

    expect(await screen.findByText('Stove installation')).toBeOnTheScreen();
    // Typed text follows the phone's text size up to the app's cap.
    await atFontScale(2, () => expect(input().props.allowFontScaling).toBe(false));
    expect(screen.getByText('Massage at home')).toBeOnTheScreen();
    expect(await screen.findByRole('radio', { name: 'Massage' })).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: copy.clear }));
    expect(screen.queryByText('Stove installation')).toBeNull();
    expect(await loadRecentSearches()).toEqual([]);
  });

  it('suggests categories, services and providers while typing; a service searches for it', async () => {
    server.use(
      categories,
      mockApi.get('/providers/suggestions', { categoryIds: [MASSAGE], services: ['AC service', 'AC service and cleaning'], providers: [{ id: 'p1', name: 'Sejuk Abadi AC' }] }),
    );
    await render(<SearchScreen />, { wrapper: createTestWrapper() });

    await fireEvent.changeText(input(), 'AC servi');
    expect(await screen.findByText(copy.suggestions)).toBeOnTheScreen();
    expect(await screen.findByRole('button', { name: 'Massage' })).toBeOnTheScreen();
    expect(screen.getByText('Sejuk Abadi AC')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'AC service and cleaning' }));

    expect(providerSearch.get().q).toBe('AC service and cleaning');
    expect(router.dismissTo).toHaveBeenCalledWith('/providers');
    await waitFor(async () => expect(await loadRecentSearches()).toEqual(['AC service and cleaning']));
  });

  it('a category suggestion lists that category; a provider suggestion opens its profile', async () => {
    providerSearch.setFilters({ ...NO_FILTERS, maxKm: 5 });
    server.use(categories, mockApi.get('/providers/suggestions', { categoryIds: [MASSAGE], services: [], providers: [{ id: 'p1', name: 'Pijat Sehat' }] }));
    await render(<SearchScreen />, { wrapper: createTestWrapper() });

    await fireEvent.changeText(input(), 'pij');
    await fireEvent.press(await screen.findByRole('button', { name: 'Pijat Sehat' }));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/provider/[id]', params: { id: 'p1' } });

    await fireEvent.press(screen.getByRole('button', { name: 'Massage' }));
    expect(providerSearch.get()).toEqual({ q: '', filters: { ...NO_FILTERS, maxKm: 5, categoryId: MASSAGE } });
    expect(router.dismissTo).toHaveBeenCalledWith('/providers');
  });

  it('nothing to suggest: search for the text anyway', async () => {
    server.use(categories, mockApi.get('/providers/suggestions', { categoryIds: [], services: [], providers: [] }));
    await render(<SearchScreen />, { wrapper: createTestWrapper() });

    await fireEvent.changeText(input(), 'aquar');
    expect(await screen.findByText(copy.none)).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Search for “aquar”' }));
    expect(providerSearch.get().q).toBe('aquar');
  });

  it('the keyboard’s Search searches for the text; blank text does nothing', async () => {
    server.use(categories, mockApi.get('/providers/suggestions', { categoryIds: [], services: [], providers: [] }));
    await render(<SearchScreen />, { wrapper: createTestWrapper() });

    await fireEvent(input(), 'submitEditing');
    expect(router.dismissTo).not.toHaveBeenCalled();
    await fireEvent.changeText(input(), ' stove ');
    await fireEvent(input(), 'submitEditing');
    expect(providerSearch.get().q).toBe('stove');
  });

  it('opens with the current search text, and a recent search searches again', async () => {
    providerSearch.setQuery('AC service');
    await rememberSearch('Stove installation');
    server.use(categories, mockApi.get('/providers/suggestions', { categoryIds: [], services: [], providers: [] }));
    await render(<SearchScreen />, { wrapper: createTestWrapper() });

    expect(input().props.value).toBe('AC service');
    await fireEvent.press(await screen.findByRole('button', { name: 'Stove installation' }));
    expect(providerSearch.get().q).toBe('Stove installation');
  });

  it('Back leaves the search as it was', async () => {
    providerSearch.setQuery('AC service');
    server.use(categories);
    await render(<SearchScreen />, { wrapper: createTestWrapper() });

    await fireEvent.changeText(input(), 'something else');
    await fireEvent.press(screen.getByRole('button', { name: copy.back }));
    expect(router.back).toHaveBeenCalled();
    expect(providerSearch.get().q).toBe('AC service');
  });
});
