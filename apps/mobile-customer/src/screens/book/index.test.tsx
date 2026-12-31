import AsyncStorage from '@react-native-async-storage/async-storage';
import { apiError, mockApi } from '@sernus/api-mocks';
import type { AvailabilityDay, PublicProviderProfile } from '@sernus/contracts';
import { messages } from '@sernus/i18n';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';

import { tokens } from '@/utils/session';
import { anAddress } from '@/utils/test-address';
import { aCreatedBooking } from '@/utils/test-bookings';
import { PROVIDER, aProfile, aQuoteService, aStandardService } from '@/utils/test-catalog';
import { atFontScale } from '@/utils/test-font-scale';
import { createTestWrapper } from '@/utils/test-providers';
import { router } from '@/utils/test-router';
import { server } from '@/utils/test-server';

import { BookScreen } from './index';

jest.mock('expo-router', () => jest.requireActual<typeof import('@/utils/test-router')>('@/utils/test-router').expoRouter);

const copy = messages.en.customer.booking;
const CLEANING = aStandardService();
const INSTALL = aStandardService({ id: '0190a000-0000-7000-8000-0000000000d3', title: 'AC installation', price: 450_000, duration: { kind: 'hours', hours: 2 }, maxQuantity: 3 });
const home = anAddress({ note: 'Gate code 1234' });
const office = anAddress({ id: '0190a000-0000-7000-8000-0000000000a2', label: 'Office', address: 'Jl. Sudirman 1, Bekasi', isDefault: false });

// Sat 14 Nov 2026 in Jakarta (UTC+7): open 08:00-12:00, 10:00 and 11:00 still free.
const day = (over: Partial<AvailabilityDay> = {}): AvailabilityDay => ({
  date: '2026-11-14',
  hours: { opens: '08:00', closes: '12:00' },
  closed: false,
  closedReason: null,
  slots: [
    { start: '2026-11-14T03:00:00.000Z', time: '10:00' },
    { start: '2026-11-14T04:00:00.000Z', time: '11:00' },
  ],
  ...over,
});

let hoursAsked: (string | null)[] = [];
let sent: unknown[] = [];

const show = async ({ profile = aProfile({ services: [CLEANING, INSTALL, aQuoteService()] }), serviceId = CLEANING.id as string | null, create = () => aCreatedBooking() as unknown } = {}) => {
  server.use(
    mockApi.get('/providers/{id}', profile as PublicProviderProfile),
    mockApi.get('/user/addresses', [home, office]),
    mockApi.get('/providers/{id}/availability', ({ query }) => {
      hoursAsked.push(query.get('hours'));
      // A 3-hour visit or longer only fits from 09:00.
      const long = Number(query.get('hours')) >= 3;
      return { timeZone: 'Asia/Jakarta', days: [day({ date: '2026-11-13', slots: [] }), long ? day({ slots: [{ start: '2026-11-14T02:00:00.000Z', time: '09:00' }] }) : day()] };
    }),
    mockApi.post('/bookings', async ({ body }) => {
      sent.push(await body());
      return create() as never;
    }),
  );
  await render(<BookScreen providerId={PROVIDER} serviceId={serviceId ?? undefined} />, { wrapper: createTestWrapper() });
  await screen.findByText('Book AC Teknik Jaya');
};

beforeEach(async () => {
  hoursAsked = [];
  sent = [];
  await tokens.write({ accessToken: 'a1', refreshToken: 'r1' });
});
afterEach(async () => {
  await tokens.clear();
  await AsyncStorage.clear();
});

describe('BookScreen', () => {
  it('starts with the service picked on the profile, its total, and the first free day’s start times', async () => {
    await show();

    expect(screen.getByText('1 service · 1 hour')).toBeOnTheScreen();
    expect(screen.getAllByText('Rp 150.000')).toHaveLength(2);
    expect(await screen.findByText(/start times for a 1-hour visit/)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: '10:00' })).toBeEnabled();
    expect(screen.getByRole('button', { name: '08:00, taken' })).toBeDisabled();
    // Quote services aren't booked here.
    expect(screen.queryByText('New building AC setup')).toBeNull();
  });

  it('needs a service before it shows start times or lets the customer review', async () => {
    await show({ serviceId: null });

    expect(screen.getByText(copy.services.empty)).toBeOnTheScreen();
    expect(await screen.findByText(/add a service to see start times/)).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: '10:00' })).toBeNull();
    expect(screen.getByRole('button', { name: copy.review })).toBeDisabled();
  });

  it('adds services and units, asks for times that fit the longer visit, and takes a service out with the bin', async () => {
    await show();

    await fireEvent.press(screen.getByRole('button', { name: 'Add AC installation' }));
    expect(screen.getByText('2 services · 3 hours')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'One more AC cleaning' }));
    expect(screen.getByText('2 services, 3 units · 4 hours')).toBeOnTheScreen();
    // Under the services and in the bottom bar.
    expect(screen.getAllByText('Rp 750.000')).toHaveLength(2);
    await waitFor(() => expect(hoursAsked).toContain('4'));

    await fireEvent.press(screen.getByRole('button', { name: 'One fewer AC cleaning' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Remove AC cleaning' }));
    expect(screen.getByText('1 service · 2 hours')).toBeOnTheScreen();
  });

  it('shows the picked saved address with its note, and Change picks another', async () => {
    await show();

    expect(await screen.findByText('Gate code 1234')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Change address, now Home' }));
    await fireEvent.press(within(screen.getByTestId('bottom-sheet')).getByRole('radio', { name: /Office/ }));

    expect(await screen.findByText('Jl. Sudirman 1, Bekasi')).toBeOnTheScreen();
  });

  it('reviews the booking, submits it with its address, time and notes, then opens Booking sent', async () => {
    await show();
    await fireEvent.press(await screen.findByRole('button', { name: '10:00' }));
    await fireEvent.changeText(screen.getByPlaceholderText(copy.notes.placeholder), '  Blue gate  ');
    // Typed text follows the phone's text size up to the app's cap.
    await atFontScale(2, () => expect(screen.getByPlaceholderText(copy.notes.placeholder).props.allowFontScaling).toBe(false));
    await fireEvent.press(screen.getByRole('button', { name: copy.review }));

    const sheet = within(screen.getByTestId('bottom-sheet'));
    expect(sheet.getByText(copy.summary.title)).toBeOnTheScreen();
    expect(sheet.getByText('10:00 - 11:00 · 1 hour')).toBeOnTheScreen();
    expect(sheet.getByText('1 × 1 hour')).toBeOnTheScreen();
    expect(sheet.getByText(copy.summary.freeCancel)).toBeOnTheScreen();
    await fireEvent.press(sheet.getByRole('button', { name: copy.summary.submit }));

    await waitFor(() => expect(router.replace).toHaveBeenCalledWith({ pathname: '/booking-sent/[id]', params: { id: aCreatedBooking().id } }), { timeout: 3000 });
    expect(sent).toEqual([{ services: [{ serviceId: CLEANING.id, quantity: 1 }], start: '2026-11-14T03:00:00.000Z', address: { savedAddressId: home.id }, notes: 'Blue gate' }]);
  });

  it('opens Booking sent even though the booked time is no longer free once the lists refresh', async () => {
    let booked = false;
    await show({ create: () => ((booked = true), aCreatedBooking()) });
    // After booking, the provider's data comes back with 10:00 taken (by this booking) and the booking ongoing.
    server.use(
      mockApi.get('/providers/{id}/availability', () => ({
        timeZone: 'Asia/Jakarta',
        days: [day({ date: '2026-11-13', slots: [] }), booked ? day({ slots: [{ start: '2026-11-14T04:00:00.000Z', time: '11:00' }] }) : day()],
      })),
    );
    await fireEvent.press(await screen.findByRole('button', { name: '10:00' }));
    await fireEvent.press(screen.getByRole('button', { name: copy.review }));
    await fireEvent.press(within(screen.getByTestId('bottom-sheet')).getByRole('button', { name: copy.summary.submit }));

    await waitFor(() => expect(router.replace).toHaveBeenCalledWith({ pathname: '/booking-sent/[id]', params: { id: aCreatedBooking().id } }), { timeout: 3000 });
  });

  it('keeps everything entered when the time was just taken, and asks for another time', async () => {
    await show({ create: () => apiError(422, 'SLOT_TAKEN') });
    await fireEvent.press(await screen.findByRole('button', { name: '10:00' }));
    await fireEvent.changeText(screen.getByPlaceholderText(copy.notes.placeholder), 'Blue gate');
    await fireEvent.press(screen.getByRole('button', { name: copy.review }));
    await fireEvent.press(within(screen.getByTestId('bottom-sheet')).getByRole('button', { name: copy.summary.submit }));

    expect(await screen.findByText(/We couldn’t book 10:00/, {}, { timeout: 3000 })).toBeOnTheScreen();
    expect(screen.getByText(copy.when.taken)).toBeOnTheScreen();
    expect(screen.getByDisplayValue('Blue gate')).toBeOnTheScreen();
    expect(screen.getByText('1 service · 1 hour')).toBeOnTheScreen();
    expect(router.replace).not.toHaveBeenCalled();
  });

  it('drops the picked time when the visit no longer fits it', async () => {
    await show();
    await fireEvent.press(await screen.findByRole('button', { name: '10:00' }));
    expect(screen.getByRole('button', { name: copy.review })).toBeEnabled();

    await fireEvent.press(screen.getByRole('button', { name: 'Add AC installation' }));

    expect(await screen.findByRole('button', { name: '10:00, taken' })).toBeDisabled();
    expect(screen.getByRole('button', { name: copy.review })).toBeDisabled();
  });

  it('says so when the provider doesn’t serve the picked address', async () => {
    await show({ profile: aProfile({ services: [CLEANING], servesAddress: false }) });
    await fireEvent.press(await screen.findByRole('button', { name: '10:00' }));

    // C03 Form – Out of area: the banner at the top says what to do, the line under the address card says why.
    expect(await screen.findByText(copy.errors.outOfArea.replace('{provider}', 'AC Teknik Jaya'))).toBeOnTheScreen();
    expect(screen.getByText(copy.address.outsideArea.replace('{provider}', 'AC Teknik Jaya'))).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: copy.review })).toBeDisabled();
  });
});
