import AsyncStorage from '@react-native-async-storage/async-storage';
import { apiError, mockApi } from '@sernus/api-mocks';
import { messages } from '@sernus/i18n';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as Location from 'expo-location';
import { Linking } from 'react-native';

import { PICKED_ADDRESS_KEY } from '@/utils/account-data';
import { tokens } from '@/utils/session';
import { anAddress } from '@/utils/test-address';
import { createTestWrapper } from '@/utils/test-providers';
import { router } from '@/utils/test-router';
import { server } from '@/utils/test-server';

import { AddAddressScreen } from './index';

jest.mock('expo-router', () => jest.requireActual<typeof import('@/utils/test-router')>('@/utils/test-router').expoRouter);

const copy = messages.en.customer.addresses;
const kemang = { latitude: -6.2615, longitude: 106.8106 };

const posted = jest.fn();
/** Lets timers and answers in flight finish (the map's 400 ms settle, a query). */
const wait = (ms: number) => act(() => new Promise((resolve) => setTimeout(resolve, ms)));
beforeEach(async () => {
  await tokens.write({ accessToken: 'a1', refreshToken: 'r1' });
  server.use(
    mockApi.get('/user/addresses', [anAddress()]),
    mockApi.post('/user/addresses', async ({ body }) => {
      const sent = (await body()) as Record<string, unknown>;
      posted(sent);
      return anAddress({ id: '0190a000-0000-7000-8000-0000000000a9', ...sent });
    }),
  );
});
afterEach(() => tokens.clear());

describe('AddAddressScreen', () => {
  it('starts at the phone’s location, fills the address from the pin, and saves Home', async () => {
    await render(<AddAddressScreen />, { wrapper: createTestWrapper() });

    expect(await screen.findByDisplayValue('Jl. Melati No. 5, Bekasi Selatan, Bekasi')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: copy.save }));

    await waitFor(() => expect(posted).toHaveBeenCalledWith({ label: 'Home', address: 'Jl. Melati No. 5, Bekasi Selatan, Bekasi', lat: -6.2383, lng: 106.9756 }));
    expect(router.back).toHaveBeenCalled();
  });

  it('picks the new address for the location button when the booking form opened it', async () => {
    await render(<AddAddressScreen pickAfterSave />, { wrapper: createTestWrapper() });
    await screen.findByDisplayValue('Jl. Melati No. 5, Bekasi Selatan, Bekasi');
    await fireEvent.press(screen.getByRole('button', { name: copy.save }));

    await waitFor(() => expect(router.back).toHaveBeenCalled());
    expect(await AsyncStorage.getItem(PICKED_ADDRESS_KEY)).toBe('0190a000-0000-7000-8000-0000000000a9');
  });

  it('moves the pin with the map, and saves Other with its name, the note and as the default', async () => {
    jest.mocked(Location.reverseGeocodeAsync).mockResolvedValueOnce([{ formattedAddress: 'Jl. Melati No. 5, Bekasi Selatan, Bekasi' } as Location.LocationGeocodedAddress]);
    jest.mocked(Location.reverseGeocodeAsync).mockResolvedValueOnce([{ formattedAddress: 'Jl. Kemang Raya No. 8, Bangka, Jakarta Selatan' } as Location.LocationGeocodedAddress]);
    await render(<AddAddressScreen />, { wrapper: createTestWrapper() });
    await screen.findByDisplayValue('Jl. Melati No. 5, Bekasi Selatan, Bekasi');

    await fireEvent(screen.getByTestId('map'), 'cameraMove', { coordinates: kemang, zoom: 17 });
    expect(await screen.findByDisplayValue('Jl. Kemang Raya No. 8, Bangka, Jakarta Selatan')).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('radio', { name: copy.labels.other }));
    await fireEvent.changeText(screen.getByLabelText(copy.labelName), 'Mom’s house');
    await fireEvent.changeText(screen.getByLabelText(copy.noteLabel), 'Blue gate, next to the bakery');
    await fireEvent.press(screen.getByRole('checkbox', { name: copy.makeDefault }));
    await fireEvent.press(screen.getByRole('button', { name: copy.save }));

    await waitFor(() =>
      expect(posted).toHaveBeenCalledWith({
        label: 'Mom’s house',
        address: 'Jl. Kemang Raya No. 8, Bangka, Jakarta Selatan',
        lat: kemang.latitude,
        lng: kemang.longitude,
        note: 'Blue gate, next to the bakery',
        makeDefault: true,
      }),
    );
  });

  it('keeps an address the customer typed when the map moves', async () => {
    await render(<AddAddressScreen />, { wrapper: createTestWrapper() });
    await screen.findByDisplayValue('Jl. Melati No. 5, Bekasi Selatan, Bekasi');

    await fireEvent.changeText(screen.getByLabelText(copy.addressLabel), 'Jl. Melati 5, rumah pagar biru');
    await fireEvent(screen.getByTestId('map'), 'cameraMove', { coordinates: kemang, zoom: 17 });
    await wait(600);

    expect(screen.getByDisplayValue('Jl. Melati 5, rumah pagar biru')).toBeOnTheScreen();
  });

  it('starts on Bekasi when location isn’t allowed', async () => {
    jest.mocked(Location.requestForegroundPermissionsAsync).mockResolvedValueOnce({ granted: false, status: 'denied' } as Location.LocationPermissionResponse);
    jest.mocked(Location.reverseGeocodeAsync).mockResolvedValueOnce([]);
    await render(<AddAddressScreen />, { wrapper: createTestWrapper() });

    await waitFor(() => expect(Location.reverseGeocodeAsync).toHaveBeenCalledWith({ latitude: -6.2383, longitude: 106.9756 }));
    expect(Location.getCurrentPositionAsync).not.toHaveBeenCalled();
  });

  it('says location is off, and Turn on location asks again and moves the map to the phone', async () => {
    jest.mocked(Location.requestForegroundPermissionsAsync).mockResolvedValueOnce({ granted: false, status: 'denied', canAskAgain: true } as Location.LocationPermissionResponse);
    await render(<AddAddressScreen />, { wrapper: createTestWrapper() });

    expect(await screen.findByText('Location is off, so the map starts in Bekasi. Move it to your address.')).toBeOnTheScreen();
    jest.mocked(Location.getCurrentPositionAsync).mockResolvedValueOnce({ coords: kemang } as Location.LocationObject);
    await fireEvent.press(screen.getByRole('button', { name: 'Turn on location' }));

    await waitFor(() => expect(screen.queryByText('Turn on location')).toBeNull());
    await waitFor(() => expect(Location.reverseGeocodeAsync).toHaveBeenLastCalledWith(kemang));
  });

  it('opens the phone’s settings when location was refused for good', async () => {
    const settings = jest.spyOn(Linking, 'openSettings').mockResolvedValue();
    jest.mocked(Location.requestForegroundPermissionsAsync).mockResolvedValueOnce({ granted: false, status: 'denied', canAskAgain: false } as Location.LocationPermissionResponse);
    await render(<AddAddressScreen />, { wrapper: createTestWrapper() });

    await fireEvent.press(await screen.findByRole('button', { name: 'Turn on location' }));

    expect(settings).toHaveBeenCalled();
  });

  it('asks for the address and a name for Other', async () => {
    jest.mocked(Location.reverseGeocodeAsync).mockResolvedValueOnce([]);
    await render(<AddAddressScreen />, { wrapper: createTestWrapper() });

    await fireEvent.press(await screen.findByRole('radio', { name: copy.labels.other }));
    await fireEvent.press(screen.getByRole('button', { name: copy.save }));

    expect(await screen.findByText(copy.addressRequired)).toBeOnTheScreen();
    expect(screen.getByText(copy.labelNameRequired)).toBeOnTheScreen();
    expect(posted).not.toHaveBeenCalled();
  });

  it('doesn’t offer the default switch for the first address (it becomes the default)', async () => {
    const listed = jest.fn();
    server.use(mockApi.get('/user/addresses', () => (listed(), [])));
    await render(<AddAddressScreen />, { wrapper: createTestWrapper() });

    await screen.findByDisplayValue('Jl. Melati No. 5, Bekasi Selatan, Bekasi');
    await waitFor(() => expect(listed).toHaveBeenCalled());
    await wait(50);
    expect(screen.queryByRole('checkbox', { name: copy.makeDefault })).toBeNull();
  });

  it('says when 10 addresses are already saved', async () => {
    server.use(mockApi.post('/user/addresses', () => apiError(422, 'ADDRESS_LIMIT', { details: { max: 10 } })));
    await render(<AddAddressScreen />, { wrapper: createTestWrapper() });

    await screen.findByDisplayValue('Jl. Melati No. 5, Bekasi Selatan, Bekasi');
    await fireEvent.press(screen.getByRole('button', { name: copy.save }));

    expect(await screen.findByRole('alert', { name: 'You can save up to 10 addresses. Delete one to add another.' })).toBeOnTheScreen();
  });
});
