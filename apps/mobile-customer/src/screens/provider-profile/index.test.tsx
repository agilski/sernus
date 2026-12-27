import { apiError, mockApi } from '@sernus/api-mocks';
import type { PublicProviderProfile } from '@sernus/contracts';
import { messages } from '@sernus/i18n';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';

import { tokens } from '@/utils/session';
import { anAddress } from '@/utils/test-address';
import { PROVIDER, aCategory, aProfile, aQuoteService, aReview, aReviewPage, anArea, REVIEW_2 } from '@/utils/test-catalog';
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
  mockApi.get('/areas', [anArea()]),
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
    expect(screen.getAllByText('Bekasi')).toHaveLength(2);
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

  it('hides the parts it has nothing for: gallery, reviews, warranty, links', async () => {
    await show(aProfile({ details: null }));
    await screen.findByText('AC Teknik Jaya');
    expect(screen.queryByText(copy.gallery)).toBeNull();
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

  it('Book now and a Book now service ask a guest to log in; Ask a question opens the coming soon page for now', async () => {
    await show(aProfile());
    await fireEvent.press(await screen.findByRole('button', { name: copy.bookNow }));
    expect(within(screen.getByTestId('bottom-sheet')).getByText(gate.bookTitle)).toBeOnTheScreen();
    expect(screen.getByText('Log in or create an account to book AC Teknik Jaya. It only takes a minute.')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: copy.askQuestion }));
    expect(router.push).toHaveBeenCalledWith('/coming-soon');
  });

  it('a provider that only quotes offers Request a quote', async () => {
    await show(aProfile({ services: [aQuoteService()] }));
    expect(await screen.findByRole('button', { name: copy.requestQuote })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: copy.bookNow })).toBeNull();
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

  it('shows the latest reviews and the gallery, each with See all', async () => {
    server.use(mockApi.get('/providers/{id}/reviews', aReviewPage([aReview(), aReview({ id: REVIEW_2, authorName: null, comment: 'Very thorough.' })])));
    const photo = (n: number) => ({ id: `0190a000-0000-7000-8000-00000000080${n}`, url: `https://files.test/${n}`, thumbnailUrl: null });
    await show(aProfile({ rating: { average: 4.9, count: 128 }, photos: { cover: null, profile: null, gallery: [photo(1), photo(2), photo(3), photo(4)] } }));

    expect(await screen.findByText('4.9 (128 reviews)')).toBeOnTheScreen();
    expect(await screen.findByText('Andi P.')).toBeOnTheScreen();
    expect(screen.getByText(copy.aCustomer)).toBeOnTheScreen();
    expect(screen.getAllByText('Booked: AC cleaning')).toHaveLength(2);
    await fireEvent.press(screen.getByRole('button', { name: 'See all 128 reviews' }));
    await fireEvent.press(screen.getByRole('button', { name: 'See all 4 photos' }));
    expect(router.push).toHaveBeenNthCalledWith(1, { pathname: '/provider/[id]/reviews', params: { id: PROVIDER } });
    expect(router.push).toHaveBeenNthCalledWith(2, { pathname: '/provider/[id]/gallery', params: { id: PROVIDER } });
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

  it('Book now opens the booking form; a service row opens it with that service; a quote row is coming soon', async () => {
    await show(aProfile({ services: [aProfile().services[0]!, aQuoteService()], servesAddress: true }));

    await fireEvent.press(await screen.findByRole('button', { name: copy.bookNow }));
    expect(router.push).toHaveBeenLastCalledWith({ pathname: '/book/[id]', params: { id: PROVIDER } });
    await fireEvent.press(screen.getByText('AC cleaning'));
    expect(router.push).toHaveBeenLastCalledWith({ pathname: '/book/[id]', params: { id: PROVIDER, serviceId: aProfile().services[0]!.id } });
    await fireEvent.press(screen.getByText('New building AC setup'));
    expect(router.push).toHaveBeenLastCalledWith('/coming-soon');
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

  it('with a quote going: its status, and View quote', async () => {
    const ongoing = { bookingId: '0190a000-0000-7000-8000-0000000000f1', type: 'quote' as const, serviceTitle: 'New building AC setup', status: 'quote_requested' as const, scheduledAt: '2026-12-01T01:00:00.000Z', allDay: true };
    await show(aProfile({ ongoing }));
    expect(await screen.findAllByText('New building AC setup · Quote requested')).toHaveLength(2);
    await fireEvent.press(screen.getByRole('button', { name: copy.viewQuote }));
    expect(router.push).toHaveBeenCalledWith('/coming-soon');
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
