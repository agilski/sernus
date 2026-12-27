import { apiError, mockApi } from '@sernus/api-mocks';
import { messages } from '@sernus/i18n';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import * as Location from 'expo-location';

import { tokens } from '@/utils/session';
import { anAddress } from '@/utils/test-address';
import { createTestWrapper } from '@/utils/test-providers';
import { router } from '@/utils/test-router';
import { server } from '@/utils/test-server';

import { EditAddressScreen } from './index';

jest.mock('expo-router', () => jest.requireActual<typeof import('@/utils/test-router')>('@/utils/test-router').expoRouter);

const copy = messages.en.customer.addresses;
const HOME = anAddress({ address: 'Jl. Menteng Raya No. 12, Menteng, Jakarta Pusat', note: 'Gate is green, ring the bell' });
const OFFICE = anAddress({ id: '0190a000-0000-7000-8000-0000000000a2', label: 'Office', address: 'Jl. Jend. Sudirman Kav. 52, Jakarta Selatan', note: 'Lobby B, 12th floor', isDefault: false });
const MOMS = anAddress({ id: '0190a000-0000-7000-8000-0000000000a3', label: 'Mom’s house', address: 'Jl. Kemang Raya No. 8, Jakarta Selatan', isDefault: false });
const kemang = { latitude: -6.2615, longitude: 106.8106 };

const patched = jest.fn();
const deleted = jest.fn();
const sheet = () => within(screen.getByTestId('bottom-sheet'));

beforeEach(async () => {
  await tokens.write({ accessToken: 'a1', refreshToken: 'r1' });
  server.use(
    mockApi.get('/user/addresses', [HOME, OFFICE, MOMS]),
    mockApi.patch('/user/addresses/{id}', async ({ params, body }) => {
      const sent = (await body()) as Record<string, unknown>;
      patched(params.id, sent);
      return { ...OFFICE, ...sent };
    }),
    mockApi.delete('/user/addresses/{id}', ({ params }) => {
      deleted(params.id);
      return new Response(null, { status: 204 });
    }),
  );
});
afterEach(() => tokens.clear());

const open = (id: string) => render(<EditAddressScreen id={id} />, { wrapper: createTestWrapper() });

describe('EditAddressScreen', () => {
  it('fills the form from the address; the default box is ticked and locked with the line why', async () => {
    await open(HOME.id);

    expect(await screen.findByDisplayValue(HOME.address)).toBeOnTheScreen();
    expect(screen.getByDisplayValue('Gate is green, ring the bell')).toBeOnTheScreen();
    expect(screen.getByRole('radio', { name: copy.labels.home })).toBeChecked();
    const box = screen.getByRole('checkbox', { name: copy.makeDefault });
    expect(box).toBeChecked();
    expect(box).toBeDisabled();
    expect(screen.getByText('To change it, set another address as default.')).toBeOnTheScreen();
    expect(screen.getByText('Edit address')).toBeOnTheScreen();
    expect(Location.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
  });

  it('saves the changes, the moved pin and a new default, then goes back', async () => {
    jest.mocked(Location.reverseGeocodeAsync).mockResolvedValueOnce([{ formattedAddress: 'Jl. Kemang Raya No. 8, Jakarta Selatan' } as Location.LocationGeocodedAddress]);
    await open(OFFICE.id);
    await screen.findByDisplayValue(OFFICE.address);

    await fireEvent(screen.getByTestId('map'), 'cameraMove', { coordinates: kemang, zoom: 17 });
    // Past the map's settle time: the saved text stays.
    await act(() => new Promise((resolve) => setTimeout(resolve, 600)));
    expect(screen.getByDisplayValue(OFFICE.address)).toBeOnTheScreen();
    await fireEvent.changeText(screen.getByLabelText(copy.noteLabel), '');
    await fireEvent.press(screen.getByRole('checkbox', { name: copy.makeDefault }));
    await fireEvent.press(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() =>
      expect(patched).toHaveBeenCalledWith(OFFICE.id, { label: 'Office', address: OFFICE.address, lat: kemang.latitude, lng: kemang.longitude, note: null, makeDefault: true }),
    );
    expect(router.back).toHaveBeenCalled();
  });

  it('shows a custom label as Other with its name', async () => {
    await open(MOMS.id);

    expect(await screen.findByRole('radio', { name: copy.labels.other })).toBeChecked();
    expect(screen.getByDisplayValue('Mom’s house')).toBeOnTheScreen();
  });

  it('deleting the default names the address that takes over, then deletes and goes back', async () => {
    await open(HOME.id);

    await fireEvent.press(await screen.findByRole('button', { name: 'Delete address' }));
    expect(sheet().getByText('Delete Home?')).toBeOnTheScreen();
    expect(sheet().getByText('Office becomes your default address, as it’s the newest one left.')).toBeOnTheScreen();
    await fireEvent.press(sheet().getByRole('button', { name: 'Delete address' }));

    await waitFor(() => expect(deleted).toHaveBeenCalledWith(HOME.id));
    expect(router.back).toHaveBeenCalled();
  });

  it('deleting another address says it won’t be filled in any more', async () => {
    await open(OFFICE.id);

    await fireEvent.press(await screen.findByRole('button', { name: 'Delete address' }));

    expect(sheet().getByText('Delete Office?')).toBeOnTheScreen();
    expect(sheet().getByText('It won’t be filled in when you book any more.')).toBeOnTheScreen();
  });

  it('says when saving fails', async () => {
    server.use(mockApi.patch('/user/addresses/{id}', () => apiError(500, 'INTERNAL')));
    await open(OFFICE.id);
    await screen.findByDisplayValue(OFFICE.address);

    await fireEvent.press(screen.getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByRole('alert', { name: messages.en.common.auth.failed })).toBeOnTheScreen();
    expect(router.back).not.toHaveBeenCalled();
  });

  it('says the address is gone when it isn’t in the list any more, with Back', async () => {
    await open('0190a000-0000-7000-8000-0000000000ff');

    expect(await screen.findByRole('alert', { name: 'This address isn’t saved any more.' })).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: messages.en.customer.providerProfile.back }));
    expect(router.back).toHaveBeenCalled();
  });
});
