import { mockApi } from '@sernus/api-mocks';
import { messages } from '@sernus/i18n';
import { fireEvent, render, screen } from '@testing-library/react-native';

import { bookingKeys } from '@/utils/query-keys';
import { tokens } from '@/utils/session';
import { aCreatedBooking } from '@/utils/test-bookings';
import { createTestWrapper, testQueryClient } from '@/utils/test-providers';
import { router } from '@/utils/test-router';
import { server } from '@/utils/test-server';

import { BookingSentScreen } from './index';

jest.mock('expo-router', () => jest.requireActual<typeof import('@/utils/test-router')>('@/utils/test-router').expoRouter);
jest.mock('@/utils/clock', () => ({ deviceTimeZone: () => 'Asia/Jakarta' }));

const copy = messages.en.customer.booking.sent;
const booking = aCreatedBooking({
  services: [
    { id: '0190a000-0000-7000-8000-0000000000f1', title: 'AC cleaning', quantity: 1, unitPrice: 150_000, hours: 1 },
    { id: '0190a000-0000-7000-8000-0000000000f2', title: 'AC freon refill', quantity: 2, unitPrice: 250_000, hours: 1 },
  ],
  endsAt: '2026-11-14T06:30:00.000Z',
  total: 650_000,
});

const show = async (seed: boolean) => {
  const client = testQueryClient();
  if (seed) client.setQueryData(bookingKeys.created(booking.id), { booking, providerName: 'AC Teknik Jaya' });
  await render(<BookingSentScreen id={booking.id} />, { wrapper: createTestWrapper(client) });
};

beforeEach(() => tokens.write({ accessToken: 'a1', refreshToken: 'r1' }));
afterEach(() => tokens.clear());

describe('BookingSentScreen', () => {
  it('says the booking is waiting for the provider, with its reference, time, address and services', async () => {
    await show(true);

    expect(screen.getByText(copy.title)).toBeOnTheScreen();
    expect(screen.getByText(copy.status)).toBeOnTheScreen();
    expect(screen.getByText('AC Teknik Jaya will confirm soon. We’ll notify you.')).toBeOnTheScreen();
    expect(screen.getByText('SRN-2611-4821')).toBeOnTheScreen();
    expect(screen.getByText('Sat, 14 Nov 2026')).toBeOnTheScreen();
    expect(screen.getByText('10:30 - 13:30 · 3 hours')).toBeOnTheScreen();
    expect(screen.getByText('Jl. Merdeka No. 12, Bekasi')).toBeOnTheScreen();
    expect(screen.getByText('Gate code 1234')).toBeOnTheScreen();
    expect(screen.getByText('2 × 1 hour')).toBeOnTheScreen();
    expect(screen.getByText('Rp 500.000')).toBeOnTheScreen();
    expect(screen.getByText('Rp 650.000')).toBeOnTheScreen();
  });

  it('goes to My Bookings or Home', async () => {
    await show(true);

    await fireEvent.press(screen.getByRole('button', { name: copy.viewBookings }));
    expect(router.dismissTo).toHaveBeenCalledWith('/bookings');
    await fireEvent.press(screen.getByRole('button', { name: copy.home }));
    expect(router.dismissTo).toHaveBeenCalledWith('/home');
  });

  it('loads the booking when the app restarted since Submit', async () => {
    server.use(
      mockApi.get('/bookings/{id}', {
        ...booking,
        provider: { orgId: booking.providerOrgId, name: 'AC Teknik Jaya' },
        review: null,
        reschedule: null,
        cancellation: null,
        version: 0,
        step: 1,
        timeline: [],
        quote: null,
        deposit: null,
        operator: null,
      }),
    );
    await show(false);

    expect(await screen.findByText('SRN-2611-4821')).toBeOnTheScreen();
  });
});
