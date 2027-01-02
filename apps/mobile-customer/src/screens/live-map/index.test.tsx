import { mockApi } from '@sernus/api-mocks';
import { SocketEvent, type CustomerBookingDetail, type TrackingView } from '@sernus/contracts';
import { messages } from '@sernus/i18n';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { tokens } from '@/utils/session';
import { BOOKING, aBookingDetail, aTrip } from '@/utils/test-bookings';
import { fakeRealtime } from '@/utils/test-realtime';
import { aCategory, aProfile } from '@/utils/test-catalog';
import { aChatThread, THREAD_ID } from '@/utils/test-chat';
import { createTestWrapper } from '@/utils/test-providers';
import { router } from '@/utils/test-router';
import { server } from '@/utils/test-server';

import { LiveMapScreen } from './index';

jest.mock('expo-router', () => jest.requireActual<typeof import('@/utils/test-router')>('@/utils/test-router').expoRouter);
jest.mock('@/utils/clock', () => ({ deviceTimeZone: () => 'Asia/Jakarta' }));
// On the way since 10:00 in Jakarta; the last point came at 10:12, arriving around 10:20.
let mockNow = Date.parse('2026-11-14T03:15:00.000Z');
jest.mock('@/hooks/use-now', () => ({ useNow: () => mockNow }));

const copy = messages.en.customer.liveMap;
const setCameraPosition = jest.requireMock<{ setCameraPosition: jest.Mock }>('expo-maps').setCameraPosition;

const onTheWay = () => aBookingDetail({ status: 'on_the_way', step: 3 });

const show = async (booking: CustomerBookingDetail = onTheWay(), trip: TrackingView = aTrip(), category = aCategory()) => {
  server.use(
    mockApi.get('/bookings/{id}', booking),
    mockApi.get('/bookings/{id}/tracking', trip),
    mockApi.get('/providers/{id}', aProfile()),
    mockApi.get('/categories', [category]),
    mockApi.post('/chats', aChatThread()),
  );
  await render(<LiveMapScreen id={BOOKING} />, { wrapper: createTestWrapper() });
};

beforeEach(async () => {
  mockNow = Date.parse('2026-11-14T03:15:00.000Z');
  await tokens.write({ accessToken: 'a1', refreshToken: 'r1' });
});
afterEach(() => tokens.clear());

describe('LiveMapScreen (C03 Live map)', () => {
  it('shows who is coming, how far and when, on a full map that follows the trip live', async () => {
    await show();

    expect(await screen.findByText('Rudi Alamsyah is on the way')).toBeOnTheScreen();
    expect(await screen.findByText('2.4 km away · Arriving around 10:20')).toBeOnTheScreen();
    expect(screen.getByLabelText('Live map of Rudi Alamsyah on the way to your address')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: copy.message })).toBeEnabled();
    expect(fakeRealtime.watchBooking).toHaveBeenCalledWith(BOOKING);
  });

  it('moves with each live point', async () => {
    await show();
    await screen.findByText('2.4 km away · Arriving around 10:20');

    fakeRealtime.emit(SocketEvent.LocationUpdated, { bookingId: BOOKING, lat: -6.242, lng: 106.988, accuracy: 5, recordedAt: '2026-11-14T03:14:00.000Z', distanceMeters: 800, etaAt: '2026-11-14T03:18:00.000Z' });

    expect(await screen.findByText('800 m away · Arriving around 10:18')).toBeOnTheScreen();
  });

  it('running late: the tag, the title, and when they were due', async () => {
    mockNow = Date.parse('2026-11-14T04:00:00.000Z');
    await show(onTheWay(), aTrip({ runningLate: true }));

    expect(await screen.findByText('Rudi Alamsyah is running late')).toBeOnTheScreen();
    expect(screen.getByText(copy.lateTag)).toBeOnTheScreen();
    expect(screen.getByText('Was due around 10:30 · 2.4 km away')).toBeOnTheScreen();
  });

  it('location unavailable: the last known point, when it came, and the arrival time', async () => {
    await show(onTheWay(), aTrip({ stale: true }));

    expect(await screen.findByText(copy.unavailable)).toBeOnTheScreen();
    expect(screen.getByText('Last known · 10:12')).toBeOnTheScreen();
    expect(screen.getByText('Last update 10:12 · 2.4 km away · Arriving around 10:20')).toBeOnTheScreen();
  });

  it('before the first point: waiting, no distance', async () => {
    await show(onTheWay(), aTrip({ lastPoint: null, distanceMeters: null, etaAt: null }));

    expect(await screen.findByText('Rudi Alamsyah is on the way')).toBeOnTheScreen();
    expect(screen.getByText(copy.waiting)).toBeOnTheScreen();
    expect(screen.queryByText(/away/)).toBeNull();
  });

  it('keeps the arrival time while waiting for the first point', async () => {
    await show(onTheWay(), aTrip({ lastPoint: null, distanceMeters: null }));

    expect(await screen.findByText('Waiting for their first location · Arriving around 10:20')).toBeOnTheScreen();
  });

  it('Message opens the chat with the business', async () => {
    await show();

    await fireEvent.press(await screen.findByRole('button', { name: copy.message }));

    await waitFor(() => expect(router.push).toHaveBeenCalledWith({ pathname: '/chat/[id]', params: { id: THREAD_ID } }));
  });

  it('re-centre brings both the doer and the address back into view', async () => {
    await show();
    await screen.findByText('2.4 km away · Arriving around 10:20');

    await fireEvent.press(screen.getByRole('button', { name: copy.recenter }));

    expect(setCameraPosition).toHaveBeenCalledWith(expect.objectContaining({ coordinates: { latitude: (-6.255 + -6.24) / 2, longitude: (106.97 + 106.99) / 2 } }));
  });

  it('back leaves the map', async () => {
    await show();

    await fireEvent.press(await screen.findByRole('button', { name: copy.back }));

    expect(router.back).toHaveBeenCalled();
  });

  it('job started: they have arrived, in the category’s words, and the map has ended', async () => {
    await show(aBookingDetail({ status: 'on_progress', step: 4 }), aTrip({ status: 'ended' }), aCategory({ workWord: 'session', doerTitle: 'therapist' }));

    expect(await screen.findByText('Rudi Alamsyah has arrived')).toBeOnTheScreen();
    expect(await screen.findByText('The session has started.')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: copy.recenter })).toBeNull();
    expect(screen.queryByRole('button', { name: copy.message })).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: copy.backToBooking }));
    expect(router.back).toHaveBeenCalled();
  });

  it('booking cancelled: the live map has ended', async () => {
    await show(aBookingDetail({ status: 'cancelled', step: null, cancellation: { kind: 'by_provider', at: '2026-11-14T03:10:00.000Z', by: { kind: 'member', name: 'Sari', role: 'admin' }, reasonCode: null, reason: 'Our technician is sick.', photoMediaId: null } }));

    expect(await screen.findByText(copy.cancelledTitle)).toBeOnTheScreen();
    expect(screen.getByText(copy.cancelledBody)).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: copy.recenter })).toBeNull();
    expect(screen.getByRole('button', { name: copy.backToBooking })).toBeOnTheScreen();
  });
});
