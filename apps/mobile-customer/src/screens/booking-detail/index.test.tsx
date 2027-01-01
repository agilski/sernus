import { apiError, mockApi } from '@sernus/api-mocks';
import { SocketEvent, type AvailabilityDay, type CustomerBookingDetail, type TrackingView } from '@sernus/contracts';
import { messages } from '@sernus/i18n';
import { colors } from '@sernus/ui-tokens';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';

import { tokens } from '@/utils/session';
import { BOOKING, aBookingDetail, aTrip } from '@/utils/test-bookings';
import { fakeRealtime } from '@/utils/test-realtime';
import { PROVIDER, aCategory, aProfile } from '@/utils/test-catalog';
import { aChatThread, THREAD_ID } from '@/utils/test-chat';
import { createTestWrapper } from '@/utils/test-providers';
import { router } from '@/utils/test-router';
import { server } from '@/utils/test-server';

import { BookingDetailScreen } from './index';

jest.mock('expo-router', () => jest.requireActual<typeof import('@/utils/test-router')>('@/utils/test-router').expoRouter);
jest.mock('@/utils/clock', () => ({ deviceTimeZone: () => 'Asia/Jakarta' }));
// The booking starts Sat 14 Nov 2026 10:30 in Jakarta (03:30 UTC); by default it is a day before.
let mockNow = Date.parse('2026-11-13T03:30:00.000Z');
jest.mock('@/hooks/use-now', () => ({ useNow: () => mockNow }));

const copy = messages.en.customer.bookingDetail;

// Sun 15 Nov 2026: 09:00 and 13:00 free.
const day: AvailabilityDay = {
  date: '2026-11-15',
  hours: { opens: '09:00', closes: '15:00' },
  closed: false,
  closedReason: null,
  slots: [
    { start: '2026-11-15T02:00:00.000Z', time: '09:00' },
    { start: '2026-11-15T06:00:00.000Z', time: '13:00' },
  ],
};

let sent: { path: string; body: unknown }[] = [];

const record = (path: '/bookings/{id}/cancel' | '/bookings/{id}/reschedule' | '/bookings/{id}/technician-didnt-come', answer?: () => Response) =>
  mockApi.post(path, async ({ body }) => {
    sent.push({ path, body: await body() });
    return (answer ? answer() : {}) as never;
  });

const show = async (booking: CustomerBookingDetail | (() => Response) = aBookingDetail()) => {
  server.use(
    mockApi.get('/bookings/{id}', () => (typeof booking === 'function' ? booking() : booking) as never),
    mockApi.get('/providers/{id}', aProfile()),
    mockApi.get('/categories', [aCategory()]),
    mockApi.get('/providers/{id}/availability', { timeZone: 'Asia/Jakarta', days: [day] }),
    // Message and Chat open the thread with the business (15.6).
    mockApi.post('/chats', aChatThread()),
  );
  await render(<BookingDetailScreen id={BOOKING} />, { wrapper: createTestWrapper() });
};

const footer = () => within(screen.getByTestId('detail-actions'));
const sheet = () => within(screen.getByTestId('bottom-sheet'));

beforeEach(async () => {
  sent = [];
  mockNow = Date.parse('2026-11-13T03:30:00.000Z');
  await tokens.write({ accessToken: 'a1', refreshToken: 'r1' });
});
afterEach(() => tokens.clear());

describe('BookingDetailScreen', () => {
  it('shows a Booked booking: the confirmation, step, technician, details and free changes', async () => {
    await show();

    expect(await screen.findByText('SRN-2611-4821')).toBeOnTheScreen();
    expect(screen.getByText('Confirmed by AC Teknik Jaya')).toBeOnTheScreen();
    expect(screen.getByText('See you Sat 14 Nov at 10:30.')).toBeOnTheScreen();
    expect(screen.getByText('Step 2 of 6')).toBeOnTheScreen();
    expect(await screen.findByText('Rudi Alamsyah')).toBeOnTheScreen();
    expect(screen.getByText('Technician · AC Teknik Jaya')).toBeOnTheScreen();
    expect(screen.getByText(copy.estimatedTotal)).toBeOnTheScreen();
    expect(screen.getByText('Jl. Merdeka No. 12')).toBeOnTheScreen();
    expect(screen.getByText(copy.note.freeChanges)).toBeOnTheScreen();
    expect(footer().getByRole('button', { name: copy.actions.reschedule })).toBeEnabled();
    expect(footer().getByRole('button', { name: copy.actions.cancel })).toBeEnabled();
  });

  it('counts down to the auto-cancel while Pending, with no technician yet', async () => {
    await show(aBookingDetail({ status: 'pending', step: 1, confirmBy: '2026-11-14T02:30:00.000Z', operator: null }));

    expect(await screen.findByText('Auto-cancels in 23h, 1 hour before your booking.')).toBeOnTheScreen();
    expect(screen.getByText(copy.toBeAssigned)).toBeOnTheScreen();
    expect(screen.getByText(copy.assignedBefore)).toBeOnTheScreen();
    expect(screen.getByText(copy.note.freeChanges)).toBeOnTheScreen();
    expect(footer().getByRole('button', { name: copy.actions.cancelBooking })).toBeEnabled();
    expect(footer().getByRole('button', { name: copy.actions.message })).toBeOnTheScreen();
  });

  it('counts the last hours before the auto-cancel in hours', async () => {
    mockNow = Date.parse('2026-11-14T01:20:00.000Z');
    await show(aBookingDetail({ status: 'pending', step: 1, confirmBy: '2026-11-14T02:30:00.000Z', operator: null }));

    expect(await screen.findByText('Auto-cancels in 1h, 1 hour before your booking.')).toBeOnTheScreen();
  });

  it('greys out Reschedule and Cancel within 2 hours of the start', async () => {
    mockNow = Date.parse('2026-11-14T02:00:00.000Z');
    await show();

    expect(await screen.findByText('Starts in 1 hour 30 min')).toBeOnTheScreen();
    expect(screen.getByText(copy.note.noChanges)).toBeOnTheScreen();
    expect(footer().getByRole('button', { name: copy.actions.reschedule })).toBeDisabled();
    expect(footer().getByRole('button', { name: copy.actions.cancel })).toBeDisabled();
    await fireEvent.press(footer().getByRole('button', { name: copy.actions.message }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith({ pathname: '/chat/[id]', params: { id: THREAD_ID } }));
  });

  it('cancels with the picked reason and the version it saw', async () => {
    server.use(record('/bookings/{id}/cancel'));
    await show();

    await fireEvent.press(await screen.findByRole('button', { name: copy.actions.cancel }));
    expect(sheet().getByText(copy.cancel.title)).toBeOnTheScreen();
    await fireEvent.press(sheet().getByRole('radio', { name: copy.cancel.reasons.found_another_provider }));
    await fireEvent.press(sheet().getByRole('button', { name: copy.cancel.confirm }));

    await waitFor(() => expect(sent).toEqual([{ path: '/bookings/{id}/cancel', body: { version: 2, reason: 'found_another_provider' } }]));
    await waitFor(() => expect(screen.queryByTestId('bottom-sheet')).toBeNull());
  });

  it('needs a reason before cancelling', async () => {
    await show();

    await fireEvent.press(await screen.findByRole('button', { name: copy.actions.cancel }));
    expect(sheet().getByRole('button', { name: copy.cancel.confirm })).toBeDisabled();
  });

  it('says why when the cancel is refused', async () => {
    server.use(record('/bookings/{id}/cancel', () => apiError(422, 'BOOKING_LOCKED')));
    await show();

    await fireEvent.press(await screen.findByRole('button', { name: copy.actions.cancel }));
    await fireEvent.press(sheet().getByRole('radio', { name: copy.cancel.reasons.changed_plans }));
    await fireEvent.press(sheet().getByRole('button', { name: copy.cancel.confirm }));

    expect(await screen.findByText(copy.errors.locked)).toBeOnTheScreen();
  });

  it('asks for a new time from the provider’s free starts', async () => {
    server.use(record('/bookings/{id}/reschedule'));
    await show();

    await fireEvent.press(await screen.findByRole('button', { name: copy.actions.reschedule }));
    expect(sheet().getByText('Sat, 14 Nov 2026 · 10:30')).toBeOnTheScreen();
    expect(sheet().getByText(copy.reschedule.heading)).toBeOnTheScreen();
    expect(sheet().getByRole('button', { name: copy.reschedule.submit })).toBeDisabled();
    await fireEvent.press(await sheet().findByRole('button', { name: '13:00' }));
    await fireEvent.press(sheet().getByRole('button', { name: copy.reschedule.submit }));

    await waitFor(() => expect(sent).toEqual([{ path: '/bookings/{id}/reschedule', body: { version: 2, start: '2026-11-15T06:00:00.000Z' } }]));
  });

  it('says when the new time was just taken', async () => {
    server.use(record('/bookings/{id}/reschedule', () => apiError(422, 'SLOT_TAKEN')));
    await show();

    await fireEvent.press(await screen.findByRole('button', { name: copy.actions.reschedule }));
    await fireEvent.press(await sheet().findByRole('button', { name: '09:00' }));
    await fireEvent.press(sheet().getByRole('button', { name: copy.reschedule.submit }));

    expect(await screen.findByText(copy.errors.slotTaken)).toBeOnTheScreen();
  });

  it('shows the waiting request with both times, and only Chat', async () => {
    await show(
      aBookingDetail({
        reschedule: {
          id: '0190a000-0000-7000-8000-0000000000aa',
          status: 'pending',
          startsAt: '2026-11-15T06:00:00.000Z',
          endsAt: '2026-11-15T07:00:00.000Z',
          allDay: false,
          requestedAt: '2026-11-13T01:00:00.000Z',
          answerBy: '2026-11-14T02:30:00.000Z',
          decidedAt: null,
          reason: null,
        },
      }),
    );

    expect(await screen.findByText('Waiting for AC Teknik Jaya to confirm')).toBeOnTheScreen();
    expect(screen.getByText(copy.requested.title)).toBeOnTheScreen();
    expect(screen.getByText('Sun 15 Nov · 13:00')).toBeOnTheScreen();
    expect(screen.getAllByText('Sat 14 Nov · 10:30').length).toBeGreaterThan(0);
    expect(footer().queryByRole('button', { name: copy.actions.reschedule })).toBeNull();
    await fireEvent.press(footer().getByRole('button', { name: 'Chat with AC Teknik Jaya' }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith({ pathname: '/chat/[id]', params: { id: THREAD_ID } }));
  });

  it('reports a technician who didn’t come, an hour after the start', async () => {
    mockNow = Date.parse('2026-11-14T04:45:00.000Z');
    server.use(record('/bookings/{id}/technician-didnt-come'));
    await show();

    expect(await screen.findByText('Rudi Alamsyah hasn’t started the trip')).toBeOnTheScreen();
    // Stacked (2e): Message on top, the red outline action last.
    expect(within(screen.getByTestId('detail-actions-row-0')).getByRole('button', { name: copy.actions.message })).toBeOnTheScreen();
    expect(within(screen.getByTestId('detail-actions-row-1')).getByRole('button', { name: 'Technician didn’t come' })).toBeOnTheScreen();
    await fireEvent.press(footer().getByRole('button', { name: 'Technician didn’t come' }));
    expect(sheet().getByText('Technician didn’t come?')).toBeOnTheScreen();
    await fireEvent.press(sheet().getByRole('button', { name: copy.late.confirm }));

    await waitFor(() => expect(sent).toEqual([{ path: '/bookings/{id}/technician-didnt-come', body: { version: 2 } }]));
  });

  it('opens the booking details for Pending and Booked, and closes them from On the way on (C03)', async () => {
    await show(aBookingDetail({ status: 'on_the_way', step: 3 }));
    expect(await screen.findByText('AC Teknik Jaya')).toBeOnTheScreen();
    expect(screen.queryByText('Jl. Merdeka No. 12')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: copy.showDetails }));
    expect(screen.getByText('Jl. Merdeka No. 12')).toBeOnTheScreen();
  });

  it('opens the timeline with who did each step', async () => {
    await show();

    await fireEvent.press(await screen.findByRole('button', { name: copy.viewTimeline }));
    expect(screen.getByText('12 Nov, 19:05 · You booked AC cleaning.')).toBeOnTheScreen();
    expect(screen.getByText('12 Nov, 20:10 · Confirmed by AC Teknik Jaya. Rudi Alamsyah assigned.')).toBeOnTheScreen();
    expect(screen.getByText('Your technician shares their live location on the way.')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: copy.hideTimeline }));
    expect(screen.queryByText('12 Nov, 19:05 · You booked AC cleaning.')).toBeNull();
  });

  it('shows the provider’s reason when they cancelled, then finds another provider or books again', async () => {
    await show(
      aBookingDetail({
        status: 'cancelled',
        step: null,
        cancellation: { kind: 'by_provider', at: '2026-11-13T02:00:00.000Z', by: { kind: 'member', name: 'Sari', role: 'admin' }, reasonCode: null, reason: 'Our technician is sick.', photoMediaId: null },
      }),
    );

    expect(await screen.findByText('Cancelled by AC Teknik Jaya')).toBeOnTheScreen();
    expect(screen.getByText('Their reason: “Our technician is sick.” You weren’t charged.')).toBeOnTheScreen();
    expect(screen.getByText('Stopped at step 2')).toBeOnTheScreen();
    expect(screen.queryByText('Rudi Alamsyah')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: copy.viewTimeline }));
    expect(screen.getByText('12 Nov, 19:05 · You booked AC cleaning.')).toBeOnTheScreen();
    expect(screen.queryByText('Your technician shares their live location on the way.')).toBeNull();
    await fireEvent.press(footer().getByRole('button', { name: copy.actions.findAnother }));
    expect(router.navigate).toHaveBeenCalledWith('/providers');
    await fireEvent.press(footer().getByRole('button', { name: copy.actions.bookAgain }));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/book/[id]', params: { id: PROVIDER, serviceId: '0190a000-0000-7000-8000-0000000000f1' } });
  });

  it('offers to try again when the booking can’t load', async () => {
    await show(() => apiError(500, 'FAILED'));

    expect(await screen.findByText(copy.loadFailed)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: copy.tryAgain })).toBeOnTheScreen();
  });

  it('while the booking loads: Back stays, the page is a skeleton after 300 ms (no spinner)', async () => {
    await show(() => new Promise<Response>((resolve) => setTimeout(() => resolve(Response.json(aBookingDetail())), 1500)) as never);
    expect(screen.getByRole('button', { name: messages.en.common.auth.back })).toBeOnTheScreen();
    expect(screen.queryByLabelText(messages.en.common.loading)).toBeNull();
    expect(await screen.findByLabelText(messages.en.common.loading, {}, { timeout: 1000 })).toBeOnTheScreen();
  });

  it('Try again after a failed load shows the skeleton while it loads again', async () => {
    let slow = false;
    await show(() => (slow ? (new Promise<Response>((resolve) => setTimeout(() => resolve(Response.json(aBookingDetail())), 1500)) as never) : apiError(500, 'FAILED')));
    await screen.findByText(copy.loadFailed);
    slow = true;
    await fireEvent.press(screen.getByRole('button', { name: copy.tryAgain }));
    expect(await screen.findByLabelText(messages.en.common.loading, {}, { timeout: 1000 })).toBeOnTheScreen();
    expect(screen.queryByText(copy.loadFailed)).toBeNull();
  });

  it('says a booking that isn’t the customer’s isn’t there', async () => {
    await show(() => apiError(404, 'NOT_FOUND'));

    expect(await screen.findByText(copy.notFound)).toBeOnTheScreen();
  });
});

describe('BookingDetailScreen, On the way (roadmap 15.5)', () => {
  const onTheWay = aBookingDetail({ status: 'on_the_way', step: 3 });
  const showTrip = async (trip: TrackingView) => {
    mockNow = Date.parse('2026-11-14T03:15:00.000Z');
    server.use(mockApi.get('/bookings/{id}/tracking', trip));
    await show(onTheWay);
  };

  it('shows who is coming, when, and the live location card; follows the booking live', async () => {
    await showTrip(aTrip());

    expect(await screen.findByText('Rudi Alamsyah is on the way')).toBeOnTheScreen();
    expect(await screen.findByText('Arriving around 10:20.')).toBeOnTheScreen();
    // C03 On the way: orchid banner with its own outline.
    expect(screen.getByTestId('status-banner')).toHaveStyle({ backgroundColor: colors.bookingStatus.on_the_way.bg, borderWidth: 1, borderColor: colors.orchid.border });
    expect(screen.getByText('2.4 km away · live location')).toBeOnTheScreen();
    expect(screen.getByLabelText('Map of Rudi Alamsyah on the way to your address')).toBeOnTheScreen();
    expect(screen.getByText(copy.note.noChanges)).toBeOnTheScreen();
    expect(fakeRealtime.watchBooking).toHaveBeenCalledWith(BOOKING);
  });

  it('moves with each live point', async () => {
    await showTrip(aTrip());
    await screen.findByText('2.4 km away · live location');

    fakeRealtime.emit(SocketEvent.LocationUpdated, { bookingId: BOOKING, lat: -6.242, lng: 106.988, accuracy: 5, recordedAt: '2026-11-14T03:14:00.000Z', distanceMeters: 800, etaAt: '2026-11-14T03:18:00.000Z' });

    expect(await screen.findByText('800 m away · live location')).toBeOnTheScreen();
    expect(screen.getByText('Arriving around 10:18.')).toBeOnTheScreen();
  });

  it('location unavailable: the last known point and time, and the banner says so', async () => {
    await showTrip(aTrip({ stale: true }));

    expect(await screen.findByText('Arriving around 10:20. Their live location isn’t coming through right now.')).toBeOnTheScreen();
    expect(screen.getByText(copy.live.unavailable)).toBeOnTheScreen();
    expect(screen.getByText('Last update 10:12 · 2.4 km away')).toBeOnTheScreen();
  });

  it('before the first point: waiting, no distance', async () => {
    await showTrip(aTrip({ lastPoint: null, distanceMeters: null, etaAt: null }));

    expect(await screen.findByText(copy.live.waiting)).toBeOnTheScreen();
    expect(screen.queryByText(/away/)).toBeNull();
  });

  it('a point with no distance shows no distance line', async () => {
    await showTrip(aTrip({ distanceMeters: null, etaAt: null }));

    expect(await screen.findByText(copy.live.waiting)).toBeOnTheScreen();
    expect(screen.queryByText(/away/)).toBeNull();
  });

  it('running late: amber banner with how late, and Chat', async () => {
    mockNow = Date.parse('2026-11-14T04:00:00.000Z');
    server.use(mockApi.get('/bookings/{id}/tracking', aTrip({ runningLate: true })));
    await show(onTheWay);

    expect(await screen.findByText(copy.banner.runningLateTitle)).toBeOnTheScreen();
    expect(screen.getByTestId('status-banner')).toHaveStyle({ backgroundColor: colors.countdown.bg, borderWidth: 1, borderColor: colors.amber.border });
    expect(screen.getByText('Rudi Alamsyah was due around 10:30 and is 30 minutes past that. AC Teknik Jaya has been told. Chat with them for an update.')).toBeOnTheScreen();
    await fireEvent.press(within(screen.getByTestId('status-banner')).getByRole('button', { name: copy.banner.chat }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith({ pathname: '/chat/[id]', params: { id: THREAD_ID } }));
  });

  it('asks for no trip on other statuses', async () => {
    const asked = jest.fn();
    server.use(mockApi.get('/bookings/{id}/tracking', () => (asked(), aTrip())));
    await show();
    await screen.findByText('Step 2 of 6');
    expect(asked).not.toHaveBeenCalled();
    expect(fakeRealtime.watchBooking).not.toHaveBeenCalled();
  });
});
