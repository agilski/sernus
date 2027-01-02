import { apiError, mockApi } from '@sernus/api-mocks';
import type { PublicProviderProfile } from '@sernus/contracts';
import { messages } from '@sernus/i18n';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { Share } from 'react-native';

import { tokens } from '@/utils/session';
import { anAddress } from '@/utils/test-address';
import { JAKARTA, PROVIDER, aCategory, aProfile, aQuoteService, aReview, aReviewPage, anArea, REVIEW_2 } from '@/utils/test-catalog';
import { aChatThread, THREAD_ID } from '@/utils/test-chat';
import { createTestWrapper } from '@/utils/test-providers';
import { router } from '@/utils/test-router';
import { server } from '@/utils/test-server';

import { ProviderProfileScreen } from './index';

jest.mock('expo-router', () => jest.requireActual<typeof import('@/utils/test-router')>('@/utils/test-router').expoRouter);

const copy = messages.en.customer.providerProfile;
const gate = messages.en.customer.gate;
const home = anAddress();

/** Each profile request's addressId. */
let asked: (string | null)[] = [];

const serve = (profile: PublicProviderProfile | Response | (() => PublicProviderProfile)) => [
  mockApi.get('/providers/{id}', ({ query }) => {
    asked.push(query.get('addressId'));
    return typeof profile === 'function' ? profile() : profile;
  }),
  mockApi.get('/categories', [aCategory()]),
  mockApi.get('/areas', [anArea(), anArea({ id: JAKARTA, slug: 'jakarta', name: { en: 'Jakarta' } })]),
];

const show = async (profile: PublicProviderProfile | Response) => {
  server.use(...serve(profile));
  await render(<ProviderProfileScreen id={PROVIDER} />, { wrapper: createTestWrapper() });
};

beforeEach(() => {
  asked = [];
});
afterEach(() => tokens.clear());

describe('ProviderProfileScreen, as a guest', () => {
  it('shows who the provider is: Verified, cities, hours, experience, about and services', async () => {
    await show(aProfile({ services: [aProfile().services[0]!, aQuoteService()] }));

    expect(await screen.findByText('AC Teknik Jaya')).toBeOnTheScreen();
    expect(screen.getByText(copy.verified)).toBeOnTheScreen();
    expect(screen.getByText(copy.noReviews)).toBeOnTheScreen();
    expect(screen.getByText('Bekasi, Indonesia')).toBeOnTheScreen();
    expect(screen.getByText('Bekasi')).toBeOnTheScreen();
    expect(screen.getByText('8 yrs')).toBeOnTheScreen();
    expect(screen.getByText(copy.noDistance)).toBeOnTheScreen();
    expect(screen.getByText('AC specialists in Bekasi.')).toBeOnTheScreen();
    expect(screen.getByText('Standard service · 1 hour')).toBeOnTheScreen();
    expect(screen.getByText('Rp 150.000')).toBeOnTheScreen();
    expect(screen.getByText('By quote · 7 days’ notice')).toBeOnTheScreen();
    expect(screen.getByText('Rp 5.000.000')).toBeOnTheScreen();
    expect(screen.getByText(copy.customQuoteLink)).toBeOnTheScreen();
    expect(asked).toEqual([null]);
  });

  it('hides the parts it has nothing for: gallery, reviews, warranty, links, specialties', async () => {
    await show(aProfile({ details: null }));
    await screen.findByText('AC Teknik Jaya');
    expect(screen.queryByText(copy.specialties)).toBeNull();
    expect(screen.queryByTestId('photo-carousel')).toBeNull();
    expect(screen.queryByText(copy.reviews)).toBeNull();
    expect(screen.queryByText(copy.warranty)).toBeNull();
    expect(screen.queryByText(copy.findUsOnline)).toBeNull();
  });

  it('opens Provider details: team size in the category’s word, member since, verification', async () => {
    await show(aProfile());
    await fireEvent.press(await screen.findByRole('button', { name: `${copy.details}, ${copy.show}` }));

    expect(screen.getByText('6 technicians')).toBeOnTheScreen();
    expect(screen.getByText('March 2022')).toBeOnTheScreen();
    expect(screen.getByText(copy.verificationValue)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: `${copy.details}, ${copy.hide}` })).toBeOnTheScreen();
  });

  it('opens Warranty: the longest one, then each with what it covers', async () => {
    const warranty = (title: string, value: number, unit: 'days' | 'years', service: string, n: number) => ({
      id: `0190a000-0000-7000-8000-00000000090${n}`,
      title,
      covered: 'Free fixes.',
      length: { value, unit },
      services: [{ id: `0190a000-0000-7000-8000-00000000091${n}`, title: service }],
    });
    await show(aProfile({ warranties: [warranty('90-day installation warranty', 90, 'days', 'AC installation', 1), warranty('1-year freon warranty', 1, 'years', 'AC freon refill', 2)] }));
    await fireEvent.press(await screen.findByRole('button', { name: `${copy.warranty}, ${copy.show}` }));

    expect(screen.getByText('Up to 1 year · from AC Teknik Jaya, not Sernus')).toBeOnTheScreen();
    expect(screen.getByText('1-year freon warranty')).toBeOnTheScreen();
    expect(screen.getByText('Covers: AC freon refill')).toBeOnTheScreen();
  });

  it('Save asks a guest to log in', async () => {
    await show(aProfile());
    await fireEvent.press(await screen.findByRole('button', { name: copy.save }));
    expect(within(screen.getByTestId('bottom-sheet')).getByText(gate.saveTitle)).toBeOnTheScreen();
  });

  it('Book now and a Book now service ask a guest to log in', async () => {
    await show(aProfile());
    await fireEvent.press(await screen.findByRole('button', { name: copy.bookNow }));
    expect(within(screen.getByTestId('bottom-sheet')).getByText(gate.bookTitle)).toBeOnTheScreen();
    expect(screen.getByText('Log in or create an account to book AC Teknik Jaya. It only takes a minute.')).toBeOnTheScreen();
  });

  it('Ask a question asks a guest to log in to chat', async () => {
    await show(aProfile());
    await fireEvent.press(await screen.findByRole('button', { name: copy.askQuestion }));
    expect(within(screen.getByTestId('bottom-sheet')).getByText(gate.chatTitle)).toBeOnTheScreen();
    expect(screen.getByText('Log in or create an account to chat with AC Teknik Jaya. It only takes a minute.')).toBeOnTheScreen();
    expect(router.push).not.toHaveBeenCalled();
  });

  it('a provider that only quotes offers Request a quote', async () => {
    await show(aProfile({ services: [aQuoteService()] }));
    expect(await screen.findByRole('button', { name: copy.requestQuote })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: copy.bookNow })).toBeNull();
  });

  it('Request a quote, a quote service and the custom quote link ask a guest to log in', async () => {
    await show(aProfile({ services: [aQuoteService()] }));
    await fireEvent.press(await screen.findByRole('button', { name: copy.requestQuote }));
    expect(within(screen.getByTestId('bottom-sheet')).getByText(gate.quoteTitle)).toBeOnTheScreen();
    expect(screen.getByText('Log in or create an account to request a quote from AC Teknik Jaya. It only takes a minute.')).toBeOnTheScreen();
    await fireEvent.press(screen.getByText(copy.customQuoteLink));
    expect(router.push).not.toHaveBeenCalled();
  });

  it('greys Book now while bookings are paused, saying it isn’t taking bookings (no reason)', async () => {
    await show(aProfile({ acceptingBookings: false }));
    expect(await screen.findByRole('button', { name: copy.bookNow })).toBeDisabled();
    expect(screen.getByText('Not taking bookings right now')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: copy.askQuestion })).toBeEnabled();
  });

  it('opens the week’s opening hours from the opening line', async () => {
    const day = (date: string, rest: object) => ({ date, hours: { opens: '08:00', closes: '17:00' }, closed: false, closedReason: null, slots: [], ...rest });
    const from: (string | null)[] = [];
    server.use(
      mockApi.get('/providers/{id}/availability', ({ query }) => {
        from.push(query.get('from'));
        return {
          timeZone: 'Asia/Jakarta',
          days: [
            day('2026-11-16', { slots: [{ start: '2026-11-16T06:00:00.000Z', time: '13:00' }, { start: '2026-11-16T07:00:00.000Z', time: '14:00' }] }),
            day('2026-11-19', { hours: null, closed: true, closedReason: 'Public holiday' }),
            day('2026-11-22', { hours: null }),
          ],
        };
      }),
    );
    await show(aProfile());
    await fireEvent.press(await screen.findByRole('button', { name: copy.seeHours }));

    const sheet = within(screen.getByTestId('bottom-sheet'));
    expect(await sheet.findByText(copy.schedule.title)).toBeOnTheScreen();
    expect(await sheet.findByText('Public holiday')).toBeOnTheScreen();
    expect(sheet.getByText(copy.schedule.closed)).toBeOnTheScreen();
    expect(sheet.getByText(copy.schedule.dayOff)).toBeOnTheScreen();
    expect(sheet.getByText('Free slots this week: 2')).toBeOnTheScreen();
    expect(from).toHaveLength(1);
    expect(new Date(`${from[0]}T00:00:00Z`).getUTCDay()).toBe(1);
  });

  it('shows the latest reviews with See all', async () => {
    server.use(mockApi.get('/providers/{id}/reviews', aReviewPage([aReview(), aReview({ id: REVIEW_2, authorName: null, comment: 'Very thorough.' })])));
    await show(aProfile({ rating: { average: 4.9, count: 128 } }));

    expect(await screen.findByText('4.9 (128 reviews)')).toBeOnTheScreen();
    expect(await screen.findByText('Andi P.')).toBeOnTheScreen();
    expect(screen.getByText(copy.aCustomer)).toBeOnTheScreen();
    expect(screen.getAllByText('Booked: AC cleaning')).toHaveLength(2);
    await fireEvent.press(screen.getByRole('button', { name: 'See all 128 reviews' }));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/provider/[id]/reviews', params: { id: PROVIDER } });
  });

  it('says when the provider isn’t on Sernus (404)', async () => {
    await show(apiError(404, 'NOT_FOUND'));
    expect(await screen.findByText(copy.notFound)).toBeOnTheScreen();
  });

  it('offers Try again when it can’t load', async () => {
    await show(apiError(500, 'INTERNAL'));
    expect(await screen.findByText(copy.loadFailed)).toBeOnTheScreen();
    server.use(...serve(aProfile()));
    await fireEvent.press(screen.getByRole('button', { name: copy.tryAgain }));
    expect(await screen.findByText('AC Teknik Jaya')).toBeOnTheScreen();
  });

  it('while the profile loads: Back stays, the page is a skeleton after 300 ms (no spinner)', async () => {
    server.use(mockApi.get('/providers/{id}', () => new Promise((resolve) => setTimeout(() => resolve(aProfile()), 1500))), ...serve(aProfile()).slice(1));
    await render(<ProviderProfileScreen id={PROVIDER} />, { wrapper: createTestWrapper() });
    expect(screen.getByRole('button', { name: copy.back })).toBeOnTheScreen();
    expect(screen.queryByLabelText(messages.en.common.loading)).toBeNull();
    expect(await screen.findByLabelText(messages.en.common.loading, {}, { timeout: 1000 })).toBeOnTheScreen();
  });

  it('Try again after a failed load shows the skeleton while it loads again', async () => {
    await show(apiError(500, 'INTERNAL'));
    await screen.findByText(copy.loadFailed);
    server.use(mockApi.get('/providers/{id}', () => new Promise((resolve) => setTimeout(() => resolve(aProfile()), 1500))));
    await fireEvent.press(screen.getByRole('button', { name: copy.tryAgain }));
    expect(await screen.findByLabelText(messages.en.common.loading, {}, { timeout: 1000 })).toBeOnTheScreen();
    expect(screen.queryByText(copy.loadFailed)).toBeNull();
  });
});

describe('ProviderProfileScreen, C02 as built: owner answers (2027-02-13)', () => {
  const photo = (n: number) => ({ id: `0190a000-0000-7000-8000-00000000080${n}`, url: `https://files.test/${n}`, thumbnailUrl: null });

  it('leads with the gallery: a carousel with a counter that follows the swipe, tap opens the gallery; no lower Gallery card', async () => {
    await show(aProfile({ photos: { profile: null, gallery: [photo(1), photo(2), photo(3), photo(4)] } }));

    expect(await screen.findByText('1 / 4')).toBeOnTheScreen();
    expect(screen.queryByText('Gallery')).toBeNull();
    const carousel = screen.getByTestId('photo-carousel');
    await fireEvent(carousel, 'momentumScrollEnd', { nativeEvent: { contentOffset: { x: 780, y: 0 }, layoutMeasurement: { width: 390, height: 260 } } });
    expect(screen.getByText('3 / 4')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Photo 2 of 4 from AC Teknik Jaya' }));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/provider/[id]/gallery', params: { id: PROVIDER } });
  });

  it('without photos: a plain band, no counter', async () => {
    await show(aProfile());
    await screen.findByText('AC Teknik Jaya');
    expect(screen.queryByTestId('photo-carousel')).toBeNull();
    expect(screen.queryByText(/ \/ /)).toBeNull();
  });

  it('shows all four stats: jobs done, experience, on-time rate and distance', async () => {
    await show(aProfile({ jobsDone: 1340, onTimeRate: 98 }));
    expect(await screen.findByText('1,340')).toBeOnTheScreen();
    expect(screen.getByText(copy.jobsDone)).toBeOnTheScreen();
    expect(screen.getByText('8 yrs')).toBeOnTheScreen();
    expect(screen.getByText('98%')).toBeOnTheScreen();
    expect(screen.getByText(copy.onTimeRate)).toBeOnTheScreen();
    expect(screen.getByText(copy.noDistance)).toBeOnTheScreen();
  });

  it('a new provider: Jobs done reads New, and the unknowns a dash', async () => {
    await show(aProfile({ jobsDone: 0, onTimeRate: null, yearsExperience: null }));
    expect(await screen.findByText(copy.newProvider)).toBeOnTheScreen();
    expect(screen.getAllByText(copy.noValue)).toHaveLength(3);
    expect(screen.getByText(copy.experience)).toBeOnTheScreen();
  });

  it('shows the provider’s Specialties chips, and none without any', async () => {
    await show(aProfile({ specialties: ['AC servicing', 'Install'] }));
    expect(await screen.findByText(copy.specialties)).toBeOnTheScreen();
    expect(screen.getByText('AC servicing')).toBeOnTheScreen();
    expect(screen.getByText('Install')).toBeOnTheScreen();
  });

  it('the location line is the provider’s own city, not the cities it serves', async () => {
    await show(aProfile({ cityAreaId: JAKARTA }));
    expect(await screen.findByText('Jakarta, Indonesia')).toBeOnTheScreen();
    expect(screen.getAllByText('Bekasi')).toHaveLength(1);
  });

  it('no location line when the base is in no city Sernus knows', async () => {
    await show(aProfile({ cityAreaId: null }));
    await screen.findByText('AC Teknik Jaya');
    expect(screen.queryByText(/, Indonesia/)).toBeNull();
  });

  it('Share sends the provider’s sernus.com link', async () => {
    const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction', activityType: undefined });
    await show(aProfile());
    await fireEvent.press(await screen.findByRole('button', { name: copy.share }));
    expect(share).toHaveBeenCalledWith({ message: `AC Teknik Jaya on Sernus: https://sernus.com/providers/${PROVIDER}` });
    share.mockRestore();
  });
});

describe('ProviderProfileScreen, logged in', () => {
  beforeEach(async () => {
    await tokens.write({ accessToken: 'a1', refreshToken: 'r1' });
    server.use(mockApi.get('/user/addresses', [home]));
  });

  it('asks with the picked address and shows the distance', async () => {
    await show(aProfile({ distanceMeters: 2800, servesAddress: true }));
    expect(await screen.findByText('2.8 km')).toBeOnTheScreen();
    expect(screen.getByText(copy.away)).toBeOnTheScreen();
    expect(asked).toEqual([home.id]);
  });

  it('Book now opens the booking form; a service row opens it with that service; a quote row opens the quote request', async () => {
    await show(aProfile({ services: [aProfile().services[0]!, aQuoteService()], servesAddress: true }));

    await fireEvent.press(await screen.findByRole('button', { name: copy.bookNow }));
    expect(router.push).toHaveBeenLastCalledWith({ pathname: '/book/[id]', params: { id: PROVIDER } });
    await fireEvent.press(screen.getByText('AC cleaning'));
    expect(router.push).toHaveBeenLastCalledWith({ pathname: '/book/[id]', params: { id: PROVIDER, serviceId: aProfile().services[0]!.id } });
    await fireEvent.press(screen.getByText('New building AC setup'));
    expect(router.push).toHaveBeenLastCalledWith({ pathname: '/request-quote/[id]', params: { id: PROVIDER, serviceId: aQuoteService().id } });
    await fireEvent.press(screen.getByText(copy.customQuoteLink));
    expect(router.push).toHaveBeenLastCalledWith({ pathname: '/request-quote/[id]', params: { id: PROVIDER } });
  });

  it('a provider that only quotes: Request a quote opens the custom quote request', async () => {
    await show(aProfile({ services: [aQuoteService()], servesAddress: true }));
    await fireEvent.press(await screen.findByRole('button', { name: copy.requestQuote }));
    expect(router.push).toHaveBeenLastCalledWith({ pathname: '/request-quote/[id]', params: { id: PROVIDER } });
  });

  it('outside its cities: says so and greys Book now; Ask a question stays', async () => {
    await show(aProfile({ distanceMeters: 9600, servesAddress: false }));
    expect(await screen.findByText('AC Teknik Jaya doesn’t serve your Home address')).toBeOnTheScreen();
    expect(screen.getByText('From Home')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: copy.bookNow })).toBeDisabled();
    expect(screen.getByRole('button', { name: copy.askQuestion })).toBeEnabled();
  });

  it('with a booking going: the banner, then View booking and Chat', async () => {
    const ongoing = { bookingId: '0190a000-0000-7000-8000-0000000000f1', type: 'standard' as const, serviceTitle: 'AC cleaning', status: 'booked' as const, scheduledAt: '2026-11-14T03:30:00.000Z', allDay: false };
    await show(aProfile({ ongoing }));

    expect(await screen.findByText(copy.ongoingTitle)).toBeOnTheScreen();
    expect(screen.getByText('AC cleaning · Sat 14 Nov, 10:30')).toBeOnTheScreen();
    expect(screen.getByText('AC cleaning · Sat 14 Nov')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: copy.bookNow })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: copy.viewBooking }));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/booking/[id]', params: { id: ongoing.bookingId } });
    expect(screen.getByRole('button', { name: copy.chat })).toBeOnTheScreen();
  });

  it('Ask a question opens the chat with the business (15.6)', async () => {
    let body: unknown = null;
    server.use(
      mockApi.post('/chats', async ({ body: sent }) => {
        body = await sent();
        return aChatThread({ orgId: PROVIDER });
      }),
    );
    await show(aProfile());
    await fireEvent.press(await screen.findByRole('button', { name: copy.askQuestion }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith({ pathname: '/chat/[id]', params: { id: THREAD_ID } }));
    expect(body).toEqual({ orgId: PROVIDER });
  });

  it('says so when the chat can’t be opened', async () => {
    server.use(mockApi.post('/chats', () => apiError(500, 'INTERNAL')));
    await show(aProfile());
    await fireEvent.press(await screen.findByRole('button', { name: copy.askQuestion }));
    expect(await screen.findByText(messages.en.customer.chat.thread.errors.openFailed)).toBeOnTheScreen();
  });

  it('with a quote going: its status, and View quote opens the quote', async () => {
    const ongoing = { bookingId: '0190a000-0000-7000-8000-0000000000f1', type: 'quote' as const, serviceTitle: 'New building AC setup', status: 'quote_requested' as const, scheduledAt: '2026-12-01T01:00:00.000Z', allDay: true };
    await show(aProfile({ ongoing }));
    expect(await screen.findAllByText('New building AC setup · Quote requested')).toHaveLength(2);
    await fireEvent.press(screen.getByRole('button', { name: copy.viewQuote }));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/quote/[id]', params: { id: ongoing.bookingId } });
  });

  it('a quote further along opens its quote detail too', async () => {
    const ongoing = { bookingId: '0190a000-0000-7000-8000-0000000000f1', type: 'quote' as const, serviceTitle: 'New building AC setup', status: 'quote_sent' as const, scheduledAt: '2026-12-01T01:00:00.000Z', allDay: true };
    await show(aProfile({ ongoing }));
    await fireEvent.press(await screen.findByRole('button', { name: copy.viewQuote }));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/quote/[id]', params: { id: ongoing.bookingId } });
  });

  it('Save saves, and the heart turns to Saved', async () => {
    const calls: string[] = [];
    let saved = false;
    server.use(
      ...serve(() => aProfile({ saved })),
      mockApi.put('/providers/{id}/saved', () => {
        calls.push('put');
        saved = true;
        return undefined;
      }),
    );
    await render(<ProviderProfileScreen id={PROVIDER} />, { wrapper: createTestWrapper() });
    await fireEvent.press(await screen.findByRole('button', { name: copy.save }));

    await waitFor(() => expect(calls).toEqual(['put']));
    expect(await screen.findByRole('button', { name: copy.saved })).toBeOnTheScreen();
  });
});
