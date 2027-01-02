import { apiError, mockApi } from '@sernus/api-mocks';
import { SocketEvent, type AvailabilityDay, type CustomerBookingDetail, type TrackingView } from '@sernus/contracts';
import { messages } from '@sernus/i18n';
import { colors } from '@sernus/ui-tokens';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';

import { tokens } from '@/utils/session';
import { BOOKING, aBookingDetail, aMyReview, aMyReviewState, aPayment, aPaymentScreen, aTrip, anEvidence, anInvoice } from '@/utils/test-bookings';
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

const show = async (booking: CustomerBookingDetail | (() => Response) = aBookingDetail(), ...extra: Parameters<typeof server.use>) => {
  server.use(
    mockApi.get('/bookings/{id}', () => (typeof booking === 'function' ? booking() : booking) as never),
    mockApi.get('/providers/{id}', aProfile()),
    mockApi.get('/categories', [aCategory()]),
    mockApi.get('/providers/{id}/availability', { timeZone: 'Asia/Jakarta', days: [day] }),
    // Message and Chat open the thread with the business (15.6).
    mockApi.post('/chats', aChatThread()),
    // The invoice, its payments and the evidence exist only from Finished on.
    mockApi.get('/bookings/{id}/invoice', () => apiError(404, 'NOT_FOUND')),
    mockApi.get('/bookings/{id}/payment', () => apiError(404, 'NOT_FOUND')),
    mockApi.get('/bookings/{id}/evidence', () => apiError(404, 'NOT_FOUND')),
    mockApi.get('/bookings/{id}/review', aMyReviewState({ openUntil: null })),
  );
  // Registered last, so these win over the defaults above.
  if (extra.length > 0) server.use(...extra);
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

  it('the card and its expand button open the live map', async () => {
    await showTrip(aTrip());

    await fireEvent.press(await screen.findByRole('button', { name: messages.en.customer.liveMap.open }));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/live-map/[id]', params: { id: BOOKING } });

    await fireEvent.press(screen.getByLabelText('Map of Rudi Alamsyah on the way to your address'));
    expect(router.push).toHaveBeenCalledTimes(2);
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

describe('BookingDetailScreen, Finished (roadmap 15.8)', () => {
  // Finished at 11:20 in Jakarta; the invoice was sent at 11:30.
  const finished = () =>
    aBookingDetail({
      status: 'finished',
      step: 5,
      timeline: [
        { status: 'pending', at: '2026-11-12T12:05:00.000Z', by: { kind: 'customer', name: 'Dina', role: null } },
        { status: 'booked', at: '2026-11-12T13:10:00.000Z', by: { kind: 'member', name: 'Sari', role: 'admin' } },
        { status: 'on_the_way', at: '2026-11-14T03:00:00.000Z', by: { kind: 'member', name: 'Rudi Alamsyah', role: 'operator' } },
        { status: 'on_progress', at: '2026-11-14T03:25:00.000Z', by: { kind: 'member', name: 'Rudi Alamsyah', role: 'operator' } },
        { status: 'finished', at: '2026-11-14T04:20:00.000Z', by: { kind: 'member', name: 'Rudi Alamsyah', role: 'operator' } },
        { status: 'completed', at: null, by: null },
      ],
    });
  const money = (...texts: string[]) => texts.forEach((text) => expect(screen.getAllByText(text).length).toBeGreaterThan(0));

  const showFinished = async ({ invoice = anInvoice(), payment = aPaymentScreen(), evidence = anEvidence() }: { invoice?: ReturnType<typeof anInvoice> | null; payment?: ReturnType<typeof aPaymentScreen> | null; evidence?: ReturnType<typeof anEvidence> } = {}) => {
    await show(
      finished(),
      mockApi.get('/bookings/{id}/invoice', () => (invoice ? invoice : apiError(404, 'NOT_FOUND')) as never),
      mockApi.get('/bookings/{id}/payment', () => (payment ? payment : apiError(404, 'NOT_FOUND')) as never),
      mockApi.get('/bookings/{id}/evidence', evidence),
    );
  };

  beforeEach(() => {
    mockNow = Date.parse('2026-11-14T04:40:00.000Z');
  });

  it('due: the final invoice with the free admin fee, the evidence, the note and Pay', async () => {
    await showFinished();

    expect(await screen.findByText('1 × AC cleaning')).toBeOnTheScreen();
    expect(screen.getByText(copy.banner.finishedTitle)).toBeOnTheScreen();
    expect(screen.getByText(copy.banner.finishedBody)).toBeOnTheScreen();
    expect(screen.getByText('1 × Freon top-up')).toBeOnTheScreen();
    money('Rp 150.000', 'Rp 100.000', 'Rp 250.000', 'Rp 5.000');
    expect(screen.getByText(copy.invoice.free)).toBeOnTheScreen();
    expect(screen.getByText(copy.invoice.feeWaived)).toBeOnTheScreen();
    expect(screen.getByText(copy.invoice.questions)).toBeOnTheScreen();
    // The evidence: three thumbnails and the note, titled with the category's doer.
    expect(await screen.findByText('Cleaned the coil and flushed the drain line.')).toBeOnTheScreen();
    expect(screen.getByText('Technician’s note')).toBeOnTheScreen();
    expect(screen.getAllByTestId('evidence-photo')).toHaveLength(3);
    expect(footer().getByText('Pay Rp 250.000')).toBeOnTheScreen();

    fireEvent.press(footer().getByText('Pay Rp 250.000'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/pay/[id]', params: { id: BOOKING } });
  });

  it('a charged admin fee shows its amount and where it goes', async () => {
    await showFinished({ invoice: anInvoice({ adminFeeWaived: false, adminFeeCharged: 5_000, total: 255_000, balance: 255_000 }), payment: aPaymentScreen({ amount: 255_000 }) });

    expect(await screen.findByText('Rp 5.000 goes to Sernus for running the app.')).toBeOnTheScreen();
    expect(screen.queryByText(copy.invoice.free)).toBeNull();
    expect(footer().getByText('Pay Rp 255.000')).toBeOnTheScreen();
  });

  it('opens an evidence photo full size', async () => {
    await showFinished();

    fireEvent.press((await screen.findAllByTestId('evidence-photo'))[1]);
    expect(await screen.findByTestId('photo-viewer')).toBeOnTheScreen();
    expect(screen.getByText('2 of 3')).toBeOnTheScreen();
  });

  it('shows the warranties on the invoice when opened', async () => {
    await showFinished({
      invoice: anInvoice({
        warranties: [{ title: '30-day service guarantee', covered: 'Same problem within 30 days? We fix it for free.', length: { value: 30, unit: 'days' }, serviceTitle: 'AC cleaning', endsOn: '2026-12-14' }],
      }),
    });

    fireEvent.press(await screen.findByRole('button', { name: `${copy.invoice.warranty}, ${copy.invoice.show}` }));
    expect(await screen.findByText('30-day service guarantee')).toBeOnTheScreen();
    expect(screen.getByText('From AC Teknik Jaya · starts Sat, 14 Nov 2026')).toBeOnTheScreen();
    expect(screen.getByText('For AC cleaning · until Mon, 14 Dec 2026')).toBeOnTheScreen();
  });

  it('has no Warranty row when nothing is covered', async () => {
    await showFinished();

    await screen.findByText('1 × AC cleaning');
    expect(screen.queryByText(copy.invoice.warranty)).toBeNull();
  });

  it('waiting for the invoice: not ready yet, questions about the work, no Pay', async () => {
    await showFinished({ invoice: null, payment: null });

    expect(await screen.findByText(copy.invoice.notReady)).toBeOnTheScreen();
    expect(screen.getByText('AC Teknik Jaya is preparing your invoice.')).toBeOnTheScreen();
    expect(screen.getByText('We’ll let you know as soon as AC Teknik Jaya sends it. Then you can pay.')).toBeOnTheScreen();
    expect(screen.getByText(copy.invoice.questionsWork)).toBeOnTheScreen();
    expect(screen.queryByTestId('detail-actions')).toBeNull();
  });

  it('after the reminders: amber banner counting them', async () => {
    mockNow = Date.parse('2026-11-14T06:45:00.000Z');
    await showFinished();

    expect(await screen.findByText('Payment due · reminder 2 of 3')).toBeOnTheScreen();
    expect(screen.getByText('Please pay Rp 250.000 to AC Teknik Jaya by bank transfer, QRIS or cash.')).toBeOnTheScreen();
    expect(screen.getByTestId('status-banner')).toHaveStyle({ backgroundColor: colors.countdown.bg });
  });

  it('a proof waiting: the payment, when the provider was reminded, and only Chat', async () => {
    mockNow = Date.parse('2026-11-14T07:10:00.000Z');
    await showFinished({ payment: aPaymentScreen({ canPay: false, payments: [aPayment()] }) });

    expect(await screen.findByText(copy.banner.submittedTitle)).toBeOnTheScreen();
    expect(screen.getByText('Waiting for AC Teknik Jaya to confirm your payment. We reminded them at 14:05.')).toBeOnTheScreen();
    expect(screen.getByText(copy.payment.title)).toBeOnTheScreen();
    expect(screen.getByText(copy.payment.methods.bank_transfer)).toBeOnTheScreen();
    expect(screen.getByText('Sat 14 Nov, 13:05')).toBeOnTheScreen();
    expect(screen.getByText(copy.payment.viewProof)).toBeOnTheScreen();
    expect(footer().getAllByRole('button')).toHaveLength(1);
    expect(footer().getByText('Chat with AC Teknik Jaya')).toBeOnTheScreen();
    expect(screen.queryByText(copy.invoice.questions)).toBeNull();
  });

  it('a rejected proof: the reason and note, then Chat or Upload new proof', async () => {
    const rejected = aPayment({ status: 'rejected', decidedAt: '2026-11-14T06:30:00.000Z', rejection: { reason: 'amount_mismatch', note: 'Only Rp 200.000 arrived.' } });
    await showFinished({ payment: aPaymentScreen({ payments: [rejected] }) });

    expect(await screen.findByText('Payment not confirmed: amount does not match')).toBeOnTheScreen();
    expect(screen.getByText('AC Teknik Jaya’s note: “Only Rp 200.000 arrived.” Upload a new proof for the full Rp 250.000.')).toBeOnTheScreen();
    expect(screen.getByTestId('status-banner')).toHaveStyle({ backgroundColor: colors.tone.problem.bg });
    // Stacked full width, the main action on top (C03 Finished as built, 1 Jan 2027).
    expect(within(screen.getByTestId('detail-actions-row-0')).getAllByRole('button').map((b) => b.props.accessibilityLabel)).toEqual([copy.actions.uploadProof]);
    expect(within(screen.getByTestId('detail-actions-row-1')).getAllByRole('button').map((b) => b.props.accessibilityLabel)).toEqual(['Chat with AC Teknik Jaya']);
  });

  it('cash waiting for the technician: who confirms, and Chat', async () => {
    await showFinished({ payment: aPaymentScreen({ canPay: false, payments: [aPayment({ method: 'cash', proof: null })] }) });

    expect(await screen.findByText('Waiting for Rudi Alamsyah to confirm')).toBeOnTheScreen();
    expect(screen.getByText('You confirmed you paid Rp 250.000 in cash. Your booking completes when Rudi Alamsyah confirms receiving it.')).toBeOnTheScreen();
    expect(screen.getByText(copy.invoice.cashConfirmed)).toBeOnTheScreen();
    expect(footer().getByText('Chat with AC Teknik Jaya')).toBeOnTheScreen();
  });

  it('cash not received: Sernus sorts it out; View report', async () => {
    const reported = aPayment({ method: 'cash', proof: null, status: 'not_received', decidedAt: '2026-11-14T06:30:00.000Z', cashNotReceived: { reason: 'none', note: null } });
    await showFinished({ payment: aPaymentScreen({ canPay: false, payments: [reported] }) });

    expect(await screen.findByText('Rudi Alamsyah has not received the cash')).toBeOnTheScreen();
    expect(screen.getByText('Rudi Alamsyah reported not receiving Rp 250.000. Sernus will contact you both to sort it out. Your booking stays open until then.')).toBeOnTheScreen();
    expect(screen.getByText(copy.invoice.cashReview)).toBeOnTheScreen();
    fireEvent.press(footer().getByText(copy.actions.viewReport));
    expect(router.push).toHaveBeenCalledWith('/coming-soon');
  });
});

describe('BookingDetailScreen, Completed (roadmap 15.8)', () => {
  // Paid and confirmed Sat 14 Nov 13:05 in Jakarta.
  const PAID = '2026-11-14T06:05:00.000Z';
  const completed = (changes: Partial<CustomerBookingDetail> = {}) =>
    aBookingDetail({
      status: 'completed',
      step: 6,
      timeline: [
        { status: 'pending', at: '2026-11-12T12:05:00.000Z', by: { kind: 'customer', name: 'Dina', role: null } },
        { status: 'booked', at: '2026-11-12T13:10:00.000Z', by: { kind: 'member', name: 'Sari', role: 'admin' } },
        { status: 'on_the_way', at: '2026-11-14T03:00:00.000Z', by: { kind: 'member', name: 'Rudi Alamsyah', role: 'operator' } },
        { status: 'on_progress', at: '2026-11-14T03:25:00.000Z', by: { kind: 'member', name: 'Rudi Alamsyah', role: 'operator' } },
        { status: 'finished', at: '2026-11-14T04:20:00.000Z', by: { kind: 'member', name: 'Rudi Alamsyah', role: 'operator' } },
        { status: 'completed', at: PAID, by: { kind: 'member', name: 'Sari', role: 'admin' } },
      ],
      ...changes,
    });
  const paid = aPaymentScreen({ canPay: false, payments: [aPayment({ status: 'confirmed', decidedAt: PAID })] });

  const showCompleted = async (review = aMyReviewState(), booking = completed()) => {
    await show(
      booking,
      mockApi.get('/bookings/{id}/invoice', anInvoice()),
      mockApi.get('/bookings/{id}/payment', paid),
      mockApi.get('/bookings/{id}/evidence', anEvidence()),
      mockApi.get('/bookings/{id}/review', review),
    );
  };

  beforeEach(() => {
    mockNow = Date.parse('2026-11-14T08:00:00.000Z');
  });

  it('the receipt: total paid, when and how (no receipt number or download)', async () => {
    await showCompleted();

    expect(await screen.findByText(copy.receipt.title)).toBeOnTheScreen();
    const receipt = within(screen.getByTestId('receipt-card'));
    expect(receipt.getByText(copy.receipt.total)).toBeOnTheScreen();
    expect(receipt.getByText('Rp 250.000')).toBeOnTheScreen();
    expect(receipt.getByText('Sat 14 Nov, 13:05')).toBeOnTheScreen();
    expect(receipt.getByText('Bank transfer')).toBeOnTheScreen();
  });

  it('not reviewed yet: Book again and Leave a review, which opens the review screen', async () => {
    await showCompleted();

    await waitFor(() => expect(footer().getAllByRole('button').map((b) => b.props.accessibilityLabel)).toEqual([copy.actions.bookAgain, copy.actions.review]));
    expect(screen.queryByText(copy.myReview.title)).toBeNull();
    await fireEvent.press(footer().getByRole('button', { name: copy.actions.review }));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/review/[id]', params: { id: BOOKING } });
  });

  it('the window closed with no review: Book again only', async () => {
    await showCompleted(aMyReviewState({ openUntil: null }));

    expect(await screen.findByText(copy.receipt.title)).toBeOnTheScreen();
    await waitFor(() => expect(footer().getAllByRole('button').map((b) => b.props.accessibilityLabel)).toEqual([copy.actions.bookAgain]));
  });

  it('reviewed: the stars, Edited, the comment and Edit while it can change; the reply; Book again only', async () => {
    const mine = aMyReview({ editedAt: '2026-11-14T07:00:00.000Z', reply: { text: 'Thank you, Dina!', at: '2026-11-14T07:30:00.000Z', editedAt: null } });
    await showCompleted(aMyReviewState({ review: mine }));

    const card = within(await screen.findByTestId('my-review-card'));
    expect(card.getByText(copy.myReview.title)).toBeOnTheScreen();
    expect(card.getByLabelText('4 stars')).toBeOnTheScreen();
    expect(card.getByText(copy.myReview.edited)).toBeOnTheScreen();
    expect(card.getByText('Fast and tidy. Arrived on time.')).toBeOnTheScreen();
    expect(card.getByText('Reply from AC Teknik Jaya')).toBeOnTheScreen();
    expect(card.getByText('Thank you, Dina!')).toBeOnTheScreen();
    expect(screen.getByText(copy.myReview.changeWindow)).toBeOnTheScreen();
    await fireEvent.press(card.getByRole('button', { name: copy.myReview.edit }));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/review/[id]', params: { id: BOOKING } });
    expect(footer().getAllByRole('button').map((b) => b.props.accessibilityLabel)).toEqual([copy.actions.bookAgain]);
  });

  it('a day after posting: no Edit and no note', async () => {
    mockNow = Date.parse('2026-11-16T08:00:00.000Z');
    await showCompleted(aMyReviewState({ openUntil: '2026-12-14T06:05:00.000Z', review: aMyReview() }));

    expect(await screen.findByTestId('my-review-card')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: copy.myReview.edit })).toBeNull();
    expect(screen.queryByText(copy.myReview.changeWindow)).toBeNull();
  });

  it('Sernus asked: the reason, the note, until when, and Edit and Delete', async () => {
    mockNow = Date.parse('2026-11-30T08:00:00.000Z');
    const asked = aMyReview({ sernus: { action: 'asked', reason: 'personal_details', note: 'Please remove the phone number.', at: '2026-11-30T03:00:00.000Z', askedUntil: '2026-12-03T03:00:00.000Z' } });
    await showCompleted(aMyReviewState({ review: asked }));

    const card = within(await screen.findByTestId('my-review-card'));
    expect(card.getByText(copy.myReview.asked.title)).toBeOnTheScreen();
    expect(card.getByText('Reason: Shares personal details')).toBeOnTheScreen();
    expect(card.getByText('“Please remove the phone number.”')).toBeOnTheScreen();
    expect(card.getByText('You can edit or delete it until Thu 3 Dec, 10:00. It stays up meanwhile.')).toBeOnTheScreen();
    expect(card.getByRole('button', { name: copy.myReview.edit })).toBeOnTheScreen();
    await fireEvent.press(card.getByRole('button', { name: copy.myReview.delete }));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/review/[id]', params: { id: BOOKING, delete: '1' } });
  });

  it('hidden by Sernus: why, and that only you can see it; no Edit', async () => {
    const hidden = aMyReview({ hidden: true, sernus: { action: 'hidden', reason: 'personal_details', note: 'It shares a phone number.', at: '2026-11-14T07:00:00.000Z', askedUntil: null } });
    await showCompleted(aMyReviewState({ review: hidden }));

    const card = within(await screen.findByTestId('my-review-card'));
    expect(card.getByText(copy.myReview.hidden.title)).toBeOnTheScreen();
    expect(card.getByText(copy.myReview.hidden.body)).toBeOnTheScreen();
    expect(card.getByText('“It shares a phone number.”')).toBeOnTheScreen();
    expect(card.queryByRole('button', { name: copy.myReview.edit })).toBeNull();
  });

  it('kept by Sernus: the title and the note', async () => {
    const kept = aMyReview({ sernus: { action: 'kept', reason: 'other', note: 'It follows our rules.', at: '2026-11-14T07:00:00.000Z', askedUntil: null } });
    await showCompleted(aMyReviewState({ review: kept }));

    const card = within(await screen.findByTestId('my-review-card'));
    expect(card.getByText(copy.myReview.kept.title)).toBeOnTheScreen();
    expect(card.getByText('“It follows our rules.”')).toBeOnTheScreen();
  });
});
