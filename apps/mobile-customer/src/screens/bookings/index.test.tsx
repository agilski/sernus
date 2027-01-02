import { apiError, mockApi } from '@sernus/api-mocks';
import type { CustomerBookingCard, CustomerBookingCounts } from '@sernus/contracts';
import { messages } from '@sernus/i18n';
import { colors } from '@sernus/ui-tokens';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';

import { tokens } from '@/utils/session';
import { aBookingCard, aBookingPage } from '@/utils/test-bookings';
import { createTestWrapper } from '@/utils/test-providers';
import { router } from '@/utils/test-router';
import { server } from '@/utils/test-server';

import { BookingsScreen } from './index';

jest.mock('expo-router', () => jest.requireActual<typeof import('@/utils/test-router')>('@/utils/test-router').expoRouter);
jest.mock('@/utils/clock', () => ({ deviceTimeZone: () => 'Asia/Jakarta' }));
// Thu 13 Nov 2025, 10:30 in Jakarta: the builder's booking is a day later.
const mockNow = Date.parse('2025-11-13T03:30:00.000Z');
jest.mock('@/hooks/use-now', () => ({ useNow: () => mockNow }));

const copy = messages.en.customer.bookings;
const HOUR = 3_600_000;
const SERVICE = '0190a000-0000-7000-8000-0000000000f1';
const ORG = '0190a000-0000-7000-8000-0000000000b1';

const noCounts: CustomerBookingCounts = { active: 0, paymentDue: 0, past: { all: 0, completed: 0, cancelled: 0 } };
let asked: Record<string, string>[] = [];

const show = async (tabs: Partial<Record<string, CustomerBookingCard[]>>, counts: CustomerBookingCounts = noCounts) => {
  server.use(
    mockApi.get('/bookings', ({ query }) => {
      const q = Object.fromEntries(query);
      asked.push(q);
      const key = q.tab === 'past' && q.filter !== 'all' ? `past:${q.filter}` : q.tab!;
      return aBookingPage(tabs[key] ?? []);
    }),
    mockApi.get('/bookings/counts', counts),
  );
  await render(<BookingsScreen />, { wrapper: createTestWrapper() });
};

const card = (title: string) => within(screen.getByLabelText(new RegExp(`^Open ${title} with`)));
const wholeCard = (id: string) => within(screen.getByTestId(`booking-${id}`));

beforeEach(async () => {
  asked = [];
  server.use(mockApi.get('/notifications/summary', { bellCount: 0, dots: {} }));
  await tokens.write({ accessToken: 'a1', refreshToken: 'r1' });
});
afterEach(() => tokens.clear());

describe('BookingsScreen, Active', () => {
  it('lists the cards: date tile, service + more, provider, time, price, status and its line', async () => {
    const pending = aBookingCard({
      id: 'p',
      status: 'pending',
      confirmBy: new Date(mockNow + 23 * HOUR).toISOString(),
      service: { id: SERVICE, title: 'Stove repair' },
      services: [
        { id: SERVICE, title: 'Stove repair', quantity: 1, unitPrice: 200_000, hours: 1 },
        { id: '0190a000-0000-7000-8000-0000000000f2', title: 'Gas check', quantity: 1, unitPrice: 50_000, hours: 1 },
      ],
      total: 250_000,
    });
    const quote = aBookingCard({ id: 'q', type: 'quote', status: 'quote_requested', service: { id: null, title: 'Year-end party' }, services: [], allDay: true, total: 0 });
    await show({ active: [pending, quote] });

    expect(await screen.findByLabelText('Open Stove repair with AC Teknik Jaya')).toBeOnTheScreen();
    const first = card('Stove repair');
    expect(first.getByText('Nov')).toBeOnTheScreen();
    expect(first.getByText('14')).toBeOnTheScreen();
    expect(first.getByText('Fri')).toBeOnTheScreen();
    expect(first.getByText('+ 1 more', { exact: false })).toBeOnTheScreen();
    expect(first.getByText('AC Teknik Jaya')).toBeOnTheScreen();
    expect(first.getByText('10:30 - 11:30')).toBeOnTheScreen();
    expect(first.getByText('Rp 250.000')).toBeOnTheScreen();
    expect(first.getByText('Pending')).toBeOnTheScreen();
    expect(first.getByText('Waiting for confirmation · auto-cancels in 23h')).toBeOnTheScreen();

    const second = card('Year-end party');
    expect(second.getByText(copy.allDay)).toBeOnTheScreen();
    expect(second.getByText(copy.priceOnQuote)).toBeOnTheScreen();
    expect(second.getByText(copy.line.quoteRequested)).toBeOnTheScreen();
    expect(asked[0]).toEqual({ tab: 'active', filter: 'all', limit: '20' });
  });

  it('a wait of exactly an hour reads 1h; the Pending line is grey, the Booked line in its status colour', async () => {
    await show({ active: [aBookingCard({ id: 'p', status: 'pending', confirmBy: new Date(mockNow + HOUR).toISOString() }), aBookingCard({ id: 'b', status: 'booked', service: { id: SERVICE, title: 'Garden care' } })] });

    const pending = await screen.findByText('Waiting for confirmation · auto-cancels in 1h');
    expect(pending).toHaveStyle({ color: colors.neutral.muted });
    expect(screen.getByText(copy.line.booked)).toHaveStyle({ color: colors.bookingStatus.booked.fg });
  });

  it('opens a standard booking’s detail, and a quote its quote detail', async () => {
    await show({ active: [aBookingCard({ id: '0190a000-0000-7000-8000-0000000000d9', status: 'booked' }), aBookingCard({ id: 'q', type: 'quote', status: 'quote_sent', service: { id: null, title: 'Wedding' } }), aBookingCard({ id: 'r', type: 'quote', status: 'quote_requested', service: { id: null, title: 'Office fit-out' } })] });

    await fireEvent.press(await screen.findByLabelText('Open AC cleaning with AC Teknik Jaya'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/booking/[id]', params: { id: '0190a000-0000-7000-8000-0000000000d9' } });
    await fireEvent.press(screen.getByLabelText('Open Wedding with AC Teknik Jaya'));
    expect(router.push).toHaveBeenLastCalledWith({ pathname: '/quote/[id]', params: { id: 'q' } });
    await fireEvent.press(screen.getByLabelText('Open Office fit-out with AC Teknik Jaya'));
    expect(router.push).toHaveBeenLastCalledWith({ pathname: '/quote/[id]', params: { id: 'r' } });
  });

  it('marks Payment due with a dot while something waits for payment', async () => {
    await show({ active: [aBookingCard()] }, { ...noCounts, active: 1, paymentDue: 1 });
    expect(await screen.findByLabelText(copy.paymentDueDot)).toBeOnTheScreen();
  });

  it('shows no dot with nothing to pay', async () => {
    await show({ active: [aBookingCard()] }, { ...noCounts, active: 1 });
    await screen.findByText('AC cleaning');
    expect(screen.queryByLabelText(copy.paymentDueDot)).toBeNull();
  });

  it('empty: No active bookings and Find a provider', async () => {
    await show({});
    expect(await screen.findByText(copy.empty.active.title)).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: copy.empty.findProvider }));
    expect(router.navigate).toHaveBeenCalledWith('/providers');
  });

  it('a failed load offers Try again', async () => {
    let fail = true;
    server.use(
      mockApi.get('/bookings', () => (fail ? apiError(500, 'INTERNAL') : aBookingPage([aBookingCard()]))),
      mockApi.get('/bookings/counts', noCounts),
    );
    await render(<BookingsScreen />, { wrapper: createTestWrapper() });

    expect(await screen.findByText(copy.loadFailed)).toBeOnTheScreen();
    fail = false;
    await fireEvent.press(screen.getByRole('button', { name: copy.tryAgain }));
    expect(await screen.findByText('AC cleaning')).toBeOnTheScreen();
  });

  it('while the list loads: the tabs stay, the cards are a skeleton after 300 ms (no spinner)', async () => {
    server.use(
      mockApi.get('/bookings', () => new Promise((resolve) => setTimeout(() => resolve(aBookingPage([])), 1500))),
      mockApi.get('/bookings/counts', noCounts),
    );
    await render(<BookingsScreen />, { wrapper: createTestWrapper() });
    expect(screen.getByRole('tab', { name: /Active/ })).toBeOnTheScreen();
    expect(screen.queryByLabelText(messages.en.common.loading)).toBeNull();
    expect(await screen.findByLabelText(messages.en.common.loading, {}, { timeout: 1000 })).toBeOnTheScreen();
  });

  it('Try again after a failed load shows the skeleton while it loads again', async () => {
    let slow = false;
    server.use(
      mockApi.get('/bookings', () => (slow ? new Promise((resolve) => setTimeout(() => resolve(aBookingPage([])), 1500)) : apiError(500, 'INTERNAL'))),
      mockApi.get('/bookings/counts', noCounts),
    );
    await render(<BookingsScreen />, { wrapper: createTestWrapper() });
    await screen.findByText(copy.loadFailed);
    slow = true;
    await fireEvent.press(screen.getByRole('button', { name: copy.tryAgain }));
    expect(await screen.findByLabelText(messages.en.common.loading, {}, { timeout: 1000 })).toBeOnTheScreen();
    expect(screen.queryByText(copy.loadFailed)).toBeNull();
  });
});

describe('BookingsScreen, Payment due', () => {
  it('lists Finished bookings; empty says Nothing to pay without a button', async () => {
    await show({ payment_due: [aBookingCard({ status: 'finished', service: { id: SERVICE, title: 'Sound system' } })] });
    await fireEvent.press(await screen.findByRole('tab', { name: /Payment due/ }));
    expect(await screen.findByText(copy.line.finished)).toBeOnTheScreen();
    expect(asked.at(-1)).toEqual({ tab: 'payment_due', filter: 'all', limit: '20' });
  });

  it('empty', async () => {
    await show({});
    await fireEvent.press(await screen.findByRole('tab', { name: /Payment due/ }));
    expect(await screen.findByText(copy.empty.payment_due.title)).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: copy.empty.findProvider })).toBeNull();
  });
});

describe('BookingsScreen, Past', () => {
  const counts: CustomerBookingCounts = { active: 0, paymentDue: 0, past: { all: 3, completed: 2, cancelled: 1 } };
  const reviewable = aBookingCard({ id: 'c1', status: 'completed', startsAt: '2025-11-10T03:30:00.000Z', endsAt: '2025-11-10T04:30:00.000Z', review: { rating: null, openUntil: new Date(mockNow + 24 * HOUR).toISOString() } });
  const rated = aBookingCard({ id: 'c2', type: 'quote', status: 'completed', service: { id: null, title: 'Annual event' }, services: [], startsAt: '2025-11-08T03:30:00.000Z', review: { rating: 5, openUntil: null } });
  const cancelled = aBookingCard({ id: 'x1', status: 'cancelled', cancellation: 'auto_cancelled', service: { id: SERVICE, title: 'AC service' }, startsAt: '2025-10-22T03:30:00.000Z', endsAt: '2025-10-22T04:30:00.000Z' });

  const openPast = async () => {
    await show({ past: [reviewable, rated, cancelled], 'past:cancelled': [cancelled] }, counts);
    await fireEvent.press(await screen.findByRole('tab', { name: 'Past' }));
  };

  it('groups by month with the filter chips and their counts', async () => {
    await openPast();
    expect(await screen.findByText('November 2025')).toBeOnTheScreen();
    expect(screen.getByText('October 2025')).toBeOnTheScreen();
    expect(screen.getByRole('radio', { name: 'All · 3' })).toBeOnTheScreen();
    expect(screen.getByRole('radio', { name: 'Completed · 2' })).toBeOnTheScreen();
    expect(screen.getByRole('radio', { name: 'Cancelled · 1' })).toBeOnTheScreen();
    expect(card('AC service').getByText(copy.line.cancelled.auto_cancelled)).toBeOnTheScreen();
  });

  it('Leave a review opens the review screen; the stars show once rated; Book again opens the form; Request again the quote request', async () => {
    await openPast();
    await fireEvent.press(await screen.findByRole('button', { name: copy.leaveReview }));
    expect(router.push).toHaveBeenLastCalledWith({ pathname: '/review/[id]', params: { id: 'c1' } });
    expect(screen.getByLabelText('Rated 5 stars')).toBeOnTheScreen();

    await fireEvent.press(wholeCard('x1').getByRole('button', { name: copy.bookAgain }));
    expect(router.push).toHaveBeenLastCalledWith({ pathname: '/book/[id]', params: { id: ORG, serviceId: SERVICE } });
    await fireEvent.press(screen.getByRole('button', { name: copy.requestAgain }));
    expect(router.push).toHaveBeenLastCalledWith({ pathname: '/request-quote/[id]', params: { id: ORG } });
  });

  it('the Cancelled chip asks for cancelled ones and explains what it holds', async () => {
    await openPast();
    await fireEvent.press(await screen.findByRole('radio', { name: 'Cancelled · 1' }));
    expect(await screen.findByText(copy.cancelledNote)).toBeOnTheScreen();
    await waitFor(() => expect(asked.at(-1)).toEqual({ tab: 'past', filter: 'cancelled', limit: '20' }));
    await waitFor(() => expect(screen.queryByText('Annual event')).toBeNull());
  });

  it('leaving Past asks the other tabs without its filter', async () => {
    await openPast();
    await fireEvent.press(await screen.findByRole('radio', { name: 'Cancelled · 1' }));
    await fireEvent.press(screen.getByRole('tab', { name: 'Active' }));
    await waitFor(() => expect(asked.at(-1)).toEqual({ tab: 'active', filter: 'all', limit: '20' }));
  });

  it('empty: No past bookings yet', async () => {
    await show({});
    await fireEvent.press(await screen.findByRole('tab', { name: 'Past' }));
    expect(await screen.findByText(copy.empty.past.title)).toBeOnTheScreen();
  });
});

describe('BookingsScreen, tab dot (15.7)', () => {
  it('clears the Bookings dot once the tab is open', async () => {
    const seen: string[] = [];
    let dots: Record<string, boolean> = { bookings: true };
    server.use(
      mockApi.get('/notifications/summary', () => ({ bellCount: 1, dots })),
      mockApi.post('/notifications/tabs/{tab}/seen', ({ params }) => {
        seen.push(params.tab);
        dots = {};
        return { bellCount: 1, dots };
      }),
    );
    await show({});
    await waitFor(() => expect(seen).toEqual(['bookings']));
  });

  it('asks nothing when there is no dot', async () => {
    const seen: string[] = [];
    server.use(
      mockApi.post('/notifications/tabs/{tab}/seen', ({ params }) => {
        seen.push(params.tab);
        return { bellCount: 0, dots: {} };
      }),
    );
    await show({});
    expect(await screen.findByText(copy.empty.active.title)).toBeOnTheScreen();
    expect(seen).toEqual([]);
  });
});

describe('BookingsScreen, guest', () => {
  beforeEach(() => tokens.clear());

  it('asks the guest to log in, without tabs or asking the API (C04 My Bookings / Guest)', async () => {
    await show({ active: [aBookingCard()] });

    expect(await screen.findByText(copy.guest.title)).toBeOnTheScreen();
    expect(screen.getByText(copy.guest.body)).toBeOnTheScreen();
    expect(screen.getByText(copy.title)).toBeOnTheScreen();
    expect(screen.queryByRole('tab')).toBeNull();
    expect(asked).toEqual([]);
  });

  it('Log in opens log in, from the body or the header; Create an account opens sign up', async () => {
    await show({});
    const logIns = await screen.findAllByRole('button', { name: copy.guest.logIn });
    expect(logIns).toHaveLength(2);

    await fireEvent.press(logIns[1]!);
    expect(router.push).toHaveBeenLastCalledWith('/log-in');
    await fireEvent.press(logIns[0]!);
    expect(router.push).toHaveBeenLastCalledWith('/log-in');
    await fireEvent.press(screen.getByRole('button', { name: copy.guest.createAccount }));
    expect(router.push).toHaveBeenLastCalledWith('/sign-up');
  });
});
