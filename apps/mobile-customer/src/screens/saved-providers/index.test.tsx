import { apiError, mockApi } from '@sernus/api-mocks';
import { messages } from '@sernus/i18n';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';

import { tokens } from '@/utils/session';
import { anAddress } from '@/utils/test-address';
import { MASSAGE, aCard, aCategory } from '@/utils/test-catalog';
import { createTestWrapper } from '@/utils/test-providers';
import { router } from '@/utils/test-router';
import { server } from '@/utils/test-server';

import { SavedProvidersScreen } from './index';

jest.mock('expo-router', () => jest.requireActual<typeof import('@/utils/test-router')>('@/utils/test-router').expoRouter);

const copy = messages.en.customer.savedProviders;
const home = anAddress();
const ONE = '0190a000-0000-7000-8000-0000000000b1';
const TWO = '0190a000-0000-7000-8000-0000000000b2';
const THREE = '0190a000-0000-7000-8000-0000000000b3';

/** The saved list as the server holds it; DELETE takes a provider out. */
let saved: ReturnType<typeof aCard>[] = [];
let listAsked: (string | null)[] = [];
let deleted: string[] = [];

beforeEach(async () => {
  await tokens.write({ accessToken: 'a1', refreshToken: 'r1' });
  saved = [
    aCard({ id: ONE, name: 'AC Teknik Jaya', saved: true }),
    aCard({ id: TWO, name: 'Sejuk Abadi AC', saved: true, distanceMeters: 2400, fromPrice: 280_000 }),
    aCard({ id: THREE, name: 'Pijat Sehat Bekasi', categoryId: MASSAGE, saved: true }),
  ];
  listAsked = [];
  deleted = [];
  server.use(
    mockApi.get('/user/addresses', [home]),
    mockApi.get('/categories', [aCategory(), aCategory({ id: MASSAGE, slug: 'massage', name: { en: 'Massage' } })]),
    mockApi.get('/providers/saved', ({ query }) => {
      listAsked.push(query.get('addressId'));
      return saved;
    }),
    mockApi.delete('/providers/{id}/saved', ({ params }) => {
      deleted.push(params.id);
      saved = saved.filter((c) => c.id !== params.id);
      return undefined;
    }),
  );
});
afterEach(() => tokens.clear());

describe('SavedProvidersScreen', () => {
  it('lists saved providers from the picked address: category, rating · distance, price; a row opens the profile', async () => {
    await render(<SavedProvidersScreen />, { wrapper: createTestWrapper() });

    expect(await screen.findByText('AC Teknik Jaya')).toBeOnTheScreen();
    expect(screen.getByText('Pijat Sehat Bekasi')).toBeOnTheScreen();
    expect(screen.getByText('Massage')).toBeOnTheScreen();
    expect(screen.getByText('4.9 · 2.4 km')).toBeOnTheScreen();
    expect(screen.getByText('From Rp 280.000')).toBeOnTheScreen();
    expect(screen.getByText(copy.footnote)).toBeOnTheScreen();
    expect(listAsked).toEqual([home.id]);

    await fireEvent.press(screen.getByRole('button', { name: 'AC Teknik Jaya' }));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/provider/[id]', params: { id: ONE } });
  });

  it('the heart on a row removes that provider at once', async () => {
    await render(<SavedProvidersScreen />, { wrapper: createTestWrapper() });
    await fireEvent.press(await screen.findByRole('button', { name: 'Remove Sejuk Abadi AC from saved providers' }));

    await waitFor(() => expect(screen.queryByText('Sejuk Abadi AC')).toBeNull());
    expect(deleted).toEqual([TWO]);
  });

  it('Select, pick two, Remove 2 providers, confirm: both leave the list', async () => {
    await render(<SavedProvidersScreen />, { wrapper: createTestWrapper() });
    await fireEvent.press(await screen.findByRole('button', { name: copy.select }));

    expect(screen.getByText('0 selected')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Remove 0 providers' })).toBeDisabled();
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Select AC Teknik Jaya' }));
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Select Sejuk Abadi AC' }));
    expect(screen.getByText('2 selected')).toBeOnTheScreen();
    expect(router.push).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByRole('button', { name: 'Remove 2 providers' }));
    const sheet = within(screen.getByTestId('bottom-sheet'));
    expect(sheet.getByText('Remove 2 saved providers?')).toBeOnTheScreen();
    expect(sheet.getByText('AC Teknik Jaya and Sejuk Abadi AC leave your list. You can save them again from their profile.')).toBeOnTheScreen();
    await fireEvent.press(sheet.getByRole('button', { name: copy.confirm }));

    await waitFor(() => expect(screen.queryByText('Sejuk Abadi AC')).toBeNull());
    expect(screen.queryByText('AC Teknik Jaya')).toBeNull();
    expect(screen.getByText('Pijat Sehat Bekasi')).toBeOnTheScreen();
    expect(deleted.sort()).toEqual([ONE, TWO]);
    expect(screen.getByRole('button', { name: copy.select })).toBeOnTheScreen();
  });

  it('Cancel leaves Select mode without removing anything', async () => {
    await render(<SavedProvidersScreen />, { wrapper: createTestWrapper() });
    await fireEvent.press(await screen.findByRole('button', { name: copy.select }));
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Select AC Teknik Jaya' }));
    await fireEvent.press(screen.getByRole('button', { name: copy.cancel }));

    expect(screen.getByText(copy.title)).toBeOnTheScreen();
    expect(screen.queryByRole('checkbox', { name: 'Select AC Teknik Jaya' })).toBeNull();
    expect(deleted).toEqual([]);
  });

  it('says when a removal failed', async () => {
    server.use(mockApi.delete('/providers/{id}/saved', () => apiError(500, 'INTERNAL')));
    await render(<SavedProvidersScreen />, { wrapper: createTestWrapper() });
    await fireEvent.press(await screen.findByRole('button', { name: copy.select }));
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Select AC Teknik Jaya' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Remove 1 provider' }));
    await fireEvent.press(within(screen.getByTestId('bottom-sheet')).getByRole('button', { name: copy.confirm }));

    expect(await screen.findByText(copy.removeFailed)).toBeOnTheScreen();
    expect(screen.getByText('AC Teknik Jaya')).toBeOnTheScreen();
  });

  it('with none saved: the empty state and Browse providers', async () => {
    saved = [];
    await render(<SavedProvidersScreen />, { wrapper: createTestWrapper() });

    expect(await screen.findByText(copy.emptyTitle)).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: copy.select })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: copy.browse }));
    expect(router.navigate).toHaveBeenCalledWith('/providers');
  });

  it('offers Try again when the list can’t load', async () => {
    server.use(mockApi.get('/providers/saved', () => apiError(500, 'INTERNAL')));
    await render(<SavedProvidersScreen />, { wrapper: createTestWrapper() });
    expect(await screen.findByText(copy.loadFailed)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: copy.tryAgain })).toBeOnTheScreen();
  });
});
