import { apiError, mockApi } from '@sernus/api-mocks';
import type { CustomerBookingCard } from '@sernus/contracts';
import { formatDate, formatTime, messages } from '@sernus/i18n';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { deviceTimeZone } from '@/utils/clock';
import { localDay } from '@/utils/home-rules';
import { providerSearch } from '@/utils/provider-search-store';
import { tokens } from '@/utils/session';
import { anAddress } from '@/utils/test-address';
import { aBookingCard, aBookingPage, aDepositScreen, aPaymentScreen } from '@/utils/test-bookings';
import { MASSAGE, aCard, aCategory, aResult } from '@/utils/test-catalog';
import { aProfile } from '@/utils/test-profile';
import { atFontScale } from '@/utils/test-font-scale';
import { createTestWrapper } from '@/utils/test-providers';
import { router } from '@/utils/test-router';
import { server } from '@/utils/test-server';

import { HomeScreen } from './index';

jest.mock('expo-router', () => jest.requireActual<typeof import('@/utils/test-router')>('@/utils/test-router').expoRouter);

const copy = messages.en.customer.home;
const gate = messages.en.customer.gate;
const EVENT = '0190a000-0000-7000-8000-0000000000c3';
const HIDDEN = '0190a000-0000-7000-8000-0000000000c9';

/** Each provider search the screen made, as its query string. */
let searches: URLSearchParams[] = [];

const catalog = () =>
  mockApi.get('/categories', [
    aCategory(),
    aCategory({ id: MASSAGE, slug: 'massage', name: { en: 'Massage' } }),
    aCategory({ id: EVENT, slug: 'event_organizer', name: { en: 'Event Organizer' } }),
    aCategory({ id: HIDDEN, slug: 'old', name: { en: 'Old' }, hidden: true }),
  ]);

const featured = (cards = [aCard(), aCard({ id: '0190a000-0000-7000-8000-0000000000b2', name: 'Pijat Sehat Bekasi', categoryId: MASSAGE }), aCard({ id: '0190a000-0000-7000-8000-0000000000b3', name: 'Third' })]) =>
  mockApi.get('/providers', ({ query }) => {
    searches.push(query);
    return aResult(cards, { total: cards.length });
  });

const render_ = () => render(<HomeScreen />, { wrapper: createTestWrapper() });

beforeEach(() => {
  searches = [];
  providerSearch.reset();
  // Fewer than three real reviews: What customers say stays hidden unless a test says otherwise.
  server.use(mockApi.get('/reviews/highlights', { items: [] }));
});
afterEach(() => tokens.clear());

describe('HomeScreen, loading', () => {
  const loading = messages.en.common.loading;
  // Real timers: answers come late enough that a busy machine still shows the skeleton first.
  const later = <T,>(value: T, ms = 1500) => () => new Promise<T>((resolve) => setTimeout(() => resolve(value), ms));

  it('while categories and featured providers load: the hero, search and How it works stay; those sections are skeletons after 300 ms', async () => {
    server.use(mockApi.get('/categories', later([aCategory()], 4000)), mockApi.get('/providers', later(aResult([aCard()]), 4000)));
    await render_();
    expect(screen.getByRole('button', { name: copy.search })).toBeOnTheScreen();
    expect(screen.getByText(copy.howItWorks.find.title)).toBeOnTheScreen();
    expect(screen.queryAllByLabelText(loading)).toHaveLength(0);
    expect(await screen.findAllByLabelText(loading, {}, { timeout: 3000 })).toHaveLength(2);
    expect(screen.getAllByTestId('card-skeleton', { includeHiddenElements: true })).toHaveLength(2);
  });

  it('swaps each skeleton for its section at once when it arrives', async () => {
    server.use(catalog(), mockApi.get('/providers', later(aResult([aCard()]))));
    await render_();
    expect(await screen.findByRole('button', { name: 'Massage' })).toBeOnTheScreen();
    expect(await screen.findAllByLabelText(loading, {}, { timeout: 1000 })).toHaveLength(1);
    expect(await screen.findByText('AC Teknik Jaya', {}, { timeout: 3000 })).toBeOnTheScreen();
    expect(screen.queryAllByLabelText(loading)).toHaveLength(0);
  });
});

describe('HomeScreen, guest', () => {
  beforeEach(() => server.use(catalog(), featured()));

  it('welcomes the guest with Log in, the visible categories, two top-rated providers and How it works; no booking or bell', async () => {
    const bookings = jest.fn();
    server.use(mockApi.get('/bookings', () => (bookings(), aBookingPage())));
    await render_();

    expect(await screen.findByRole('button', { name: 'Massage' })).toBeOnTheScreen();
    expect(screen.getByText(copy.welcome)).toBeOnTheScreen();
    expect(screen.getByText(copy.guestTitle)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: messages.en.common.auth.logIn.submit })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'AC' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Event Organizer' })).toBeOnTheScreen();
    expect(screen.queryByText('Old')).toBeNull();

    expect(await screen.findByText('Pijat Sehat Bekasi')).toBeOnTheScreen();
    expect(screen.getByText('AC Teknik Jaya')).toBeOnTheScreen();
    expect(screen.queryByText('Third')).toBeNull();
    expect(searches.at(-1)?.get('sort')).toBe('rating');
    expect(searches.at(-1)?.has('addressId')).toBe(false);

    expect(screen.getByText(copy.howItWorks.find.title)).toBeOnTheScreen();
    expect(screen.getByText(copy.howItWorks.rate.title)).toBeOnTheScreen();
    expect(screen.getByText('1 of 5')).toBeOnTheScreen();

    expect(screen.queryByText(copy.active.title)).toBeNull();
    expect(screen.queryByRole('button', { name: copy.notifications })).toBeNull();
    expect(bookings).not.toHaveBeenCalled();
  });

  it('a category tile opens Providers with only that category', async () => {
    providerSearch.setQuery('old words');
    await render_();

    await fireEvent.press(await screen.findByRole('button', { name: 'Massage' }));

    expect(providerSearch.get()).toEqual({ q: '', filters: expect.objectContaining({ categoryId: MASSAGE, areaIds: [], sort: null }) });
    expect(router.navigate).toHaveBeenCalledWith('/providers');
  });

  it('category tiles go three to a row once phone text is bigger than 130%, so long names fit', async () => {
    await render_();
    const tile = await screen.findByRole('button', { name: 'Massage' });
    const width = () => StyleSheet.flatten(tile.props.style).width;
    const fourAcross = width();

    await atFontScale(1.3, () => expect(width()).toBe(fourAcross));
    await atFontScale(1.5, () => expect(width()).not.toBe(fourAcross));
  });

  it('See all opens Providers sorted by Highest rating', async () => {
    await render_();

    await fireEvent.press(await screen.findByRole('button', { name: copy.featured.seeAll }));

    expect(providerSearch.get().filters).toEqual(expect.objectContaining({ categoryId: null, sort: 'rating' }));
    expect(router.navigate).toHaveBeenCalledWith('/providers');
  });

  it('the search bar opens Search, and a provider card its profile', async () => {
    await render_();

    await fireEvent.press(screen.getByRole('button', { name: copy.search }));
    expect(router.push).toHaveBeenCalledWith('/search');

    await fireEvent.press(await screen.findByRole('button', { name: /^Pijat Sehat Bekasi/ }));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/provider/[id]', params: { id: '0190a000-0000-7000-8000-0000000000b2' } });
  });

  it('the heart asks a guest to log in', async () => {
    await render_();

    await fireEvent.press(await screen.findByRole('button', { name: messages.en.customer.providers.card.save.replace('{name}', 'AC Teknik Jaya') }));

    expect(within(screen.getByTestId('bottom-sheet')).getByText(gate.saveTitle)).toBeOnTheScreen();
  });
});

describe('HomeScreen, logged in', () => {
  const home = anAddress();

  beforeEach(async () => {
    await tokens.write({ accessToken: 'a1', refreshToken: 'r1' });
    server.use(mockApi.get('/user', aProfile()), mockApi.get('/user/addresses', [home]), mockApi.get('/notifications/summary', { bellCount: 3, dots: {} }), catalog(), featured());
  });

  it('greets by first name and shows the bell with the unread count, opening Notifications', async () => {
    server.use(mockApi.get('/bookings', aBookingPage([])));
    await render_();

    expect(await screen.findByText(/^Good (morning|afternoon|evening), Tara$/)).toBeOnTheScreen();
    expect(screen.getByText(copy.title)).toBeOnTheScreen();

    await fireEvent.press(await screen.findByRole('button', { name: 'Notifications, 3 unread' }));
    expect(router.push).toHaveBeenCalledWith('/notifications');

    await fireEvent.press(screen.getByRole('button', { name: copy.openProfile }));
    expect(router.push).toHaveBeenCalledWith('/profile');
  });

  it('shows the soonest active booking: service, provider, day and time, status; it opens the booking', async () => {
    const card = aBookingCard();
    server.use(mockApi.get('/bookings', aBookingPage([card])));
    await render_();

    expect(await screen.findByText(copy.active.title)).toBeOnTheScreen();
    expect(screen.getByText('AC cleaning')).toBeOnTheScreen();
    const tz = deviceTimeZone();
    expect(screen.getByText(`AC Teknik Jaya · ${formatDate(localDay(card.startsAt, tz), 'en')} · ${formatTime(card.startsAt, 'en', tz)}`)).toBeOnTheScreen();
    expect(screen.getByText('On the way')).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('button', { name: 'Open booking: AC cleaning' }));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/booking/[id]', params: { id: card.id } });

    await fireEvent.press(screen.getByRole('button', { name: copy.active.all }));
    expect(router.navigate).toHaveBeenCalledWith('/bookings');
  });

  it('an all-day booking shows the day only', async () => {
    const card = aBookingCard({ allDay: true, status: 'booked', provider: { orgId: '0190a000-0000-7000-8000-0000000000b1', name: 'Pesta Ceria' } });
    server.use(mockApi.get('/bookings', aBookingPage([card])));
    await render_();

    expect(await screen.findByText(`Pesta Ceria · ${formatDate(localDay(card.startsAt, deviceTimeZone()), 'en')}`)).toBeOnTheScreen();
  });

  /** `GET /bookings` by tab: what waits for the customer's payment, and what is active. */
  const bookingsByTab = (tabs: { active?: CustomerBookingCard[]; payment_due?: CustomerBookingCard[] }) =>
    mockApi.get('/bookings', ({ query }) => aBookingPage(tabs[query.get('tab') as 'active' | 'payment_due'] ?? []));

  it('a Finished booking to pay: Payment due, the amount and Pay, which opens Payment; the card still opens the booking', async () => {
    const due = aBookingCard({ status: 'finished' });
    server.use(bookingsByTab({ payment_due: [due] }), mockApi.get('/bookings/{id}/payment', aPaymentScreen()));
    await render_();

    expect(await screen.findByText('Payment due')).toBeOnTheScreen();
    expect(await screen.findByText('Rp 250.000 to pay')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Pay Rp 250.000' }));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/pay/[id]', params: { id: due.id } });
    await fireEvent.press(screen.getByRole('button', { name: 'Open booking: AC cleaning' }));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/booking/[id]', params: { id: due.id } });
  });

  it('Finished before the invoice, or a payment waiting for the provider: no amount and no Pay', async () => {
    server.use(bookingsByTab({ payment_due: [aBookingCard({ status: 'finished' })] }), mockApi.get('/bookings/{id}/payment', aPaymentScreen({ canPay: false })));
    await render_();

    expect(await screen.findByText('Payment due')).toBeOnTheScreen();
    await waitFor(() => expect(screen.queryByText('Rp 250.000 to pay')).toBeNull());
    expect(screen.queryByRole('button', { name: 'Pay Rp 250.000' })).toBeNull();
  });

  it('a booking to pay takes the card from an active one', async () => {
    const due = aBookingCard({ id: '0190a000-0000-7000-8000-0000000000d8', status: 'finished', service: { id: null, title: 'Full body massage' } });
    server.use(bookingsByTab({ active: [aBookingCard()], payment_due: [due] }));
    await render_();

    expect(await screen.findByText('Full body massage')).toBeOnTheScreen();
    expect(screen.queryByText('AC cleaning')).toBeNull();
    expect(screen.queryByText('On the way')).toBeNull();
  });

  it('a quote waiting for its deposit: the deposit and Pay deposit, which opens Payment', async () => {
    const quote = aBookingCard({ type: 'quote', status: 'deposit_due', service: { id: null, title: 'Wedding' } });
    server.use(bookingsByTab({ payment_due: [quote] }), mockApi.get('/bookings/{id}/payment', aDepositScreen()));
    await render_();

    expect(await screen.findByText('Wedding')).toBeOnTheScreen();
    expect(screen.getByText(messages.en.common.bookingStatus.deposit_due)).toBeOnTheScreen();
    expect(await screen.findByText('Rp 15.750.000 deposit')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: copy.active.payDeposit }));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/pay/[id]', params: { id: quote.id } });
  });

  it('a quote request opens its quote detail', async () => {
    const quote = aBookingCard({ id: '0190a000-0000-7000-8000-0000000000d7', type: 'quote', status: 'quote_requested', service: { id: null, title: 'Office fit-out' } });
    server.use(bookingsByTab({ active: [quote] }));
    await render_();

    await fireEvent.press(await screen.findByRole('button', { name: 'Open booking: Office fit-out' }));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/quote/[id]', params: { id: quote.id } });
  });

  it('hides the active booking section when nothing is active or to pay', async () => {
    server.use(mockApi.get('/bookings', aBookingPage([])));
    await render_();

    await screen.findByText(/^Good/);
    await waitFor(() => expect(screen.getByText('Pijat Sehat Bekasi')).toBeOnTheScreen());
    expect(screen.queryByText(copy.active.title)).toBeNull();
  });

  it('asks for featured providers near the picked address', async () => {
    server.use(mockApi.get('/bookings', aBookingPage([])));
    await render_();

    await waitFor(() => expect(searches.at(-1)?.get('addressId')).toBe(home.id));
    expect(searches.at(-1)?.get('sort')).toBe('rating');
  });

  it('hides Featured providers when there are none', async () => {
    server.use(mockApi.get('/bookings', aBookingPage([])), featured([]));
    await render_();

    await waitFor(() => expect(searches.length).toBeGreaterThan(0));
    await screen.findByText(/^Good/);
    expect(screen.queryByText(copy.featured.title)).toBeNull();
  });
});

describe('HomeScreen, What customers say', () => {
  const highlight = (n: number, over: { rating?: number; authorName?: string | null } = {}) => ({
    id: `0190a000-0000-7000-8000-00000000d00${n}`,
    rating: 5,
    comment: `Comment ${n}`,
    authorName: `Author ${n}.`,
    ...over,
  });

  beforeEach(() => server.use(catalog(), featured()));

  it('shows three real reviews after How it works: stars, comment and name, in a carousel that moves one card a flick', async () => {
    server.use(mockApi.get('/reviews/highlights', { items: [highlight(1), highlight(2, { rating: 4 }), highlight(3, { authorName: null })] }));
    await render_();

    expect(await screen.findByText(copy.customersSay.title)).toBeOnTheScreen();
    expect(screen.getByText('Comment 1')).toBeOnTheScreen();
    expect(screen.getByText('Author 1.')).toBeOnTheScreen();
    expect(screen.getByText('Comment 2')).toBeOnTheScreen();
    expect(screen.getByLabelText('4 stars')).toBeOnTheScreen();
    expect(screen.getByText(messages.en.customer.providerProfile.aCustomer)).toBeOnTheScreen();

    const carousel = screen.getByTestId('customers-say');
    expect(carousel.props.snapToInterval).toBe(312);
    expect(carousel.props.disableIntervalMomentum).toBe(true);
    expect(screen.getByTestId('how-it-works').props.disableIntervalMomentum).toBe(true);
  });

  it('stays hidden with fewer than three real reviews, or when they can’t load', async () => {
    await render_();
    expect(await screen.findByText(copy.howItWorks.find.title)).toBeOnTheScreen();
    expect(screen.queryByText(copy.customersSay.title)).toBeNull();

    screen.unmount();
    server.use(mockApi.get('/reviews/highlights', () => apiError(500, 'INTERNAL')));
    await render_();
    expect(await screen.findByText(copy.howItWorks.find.title)).toBeOnTheScreen();
    await waitFor(() => expect(screen.queryByText(copy.customersSay.title)).toBeNull());
  });
});

