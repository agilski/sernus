import { apiError, mockApi } from '@sernus/api-mocks';
import type { MyReviewState } from '@sernus/contracts';
import { messages } from '@sernus/i18n';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';

import { tokens } from '@/utils/session';
import { BOOKING, aBookingDetail, aMyReview, aMyReviewState } from '@/utils/test-bookings';
import { aCategory, aProfile } from '@/utils/test-catalog';
import { createTestWrapper } from '@/utils/test-providers';
import { router } from '@/utils/test-router';
import { server } from '@/utils/test-server';

import { ReviewScreen } from './index';

jest.mock('expo-router', () => jest.requireActual<typeof import('@/utils/test-router')>('@/utils/test-router').expoRouter);
jest.mock('@/utils/clock', () => ({ deviceTimeZone: () => 'Asia/Jakarta' }));
// Sat 14 Nov 2026 15:00 in Jakarta: the review was posted at 13:05.
jest.mock('@/hooks/use-now', () => ({ useNow: () => Date.parse('2026-11-14T08:00:00.000Z') }));

const copy = messages.en.customer.review;
let sent: { method: string; body: unknown }[] = [];

const show = async (state: MyReviewState = aMyReviewState(), { category = aCategory(), answer, startDeleting = false }: { category?: ReturnType<typeof aCategory>; answer?: () => Response; startDeleting?: boolean } = {}) => {
  const record = (method: string) => async ({ request }: { request: Request }) => {
    sent.push({ method, body: method === 'DELETE' ? null : await request.json() });
    return (answer ? answer() : method === 'DELETE' ? new Response(null, { status: 204 }) : aMyReview()) as never;
  };
  server.use(
    mockApi.get('/bookings/{id}/review', state),
    mockApi.get('/bookings/{id}', aBookingDetail({ status: 'completed', step: 6 })),
    mockApi.get('/providers/{id}', aProfile()),
    mockApi.get('/categories', [category]),
    mockApi.post('/bookings/{id}/review', record('POST')),
    mockApi.patch('/bookings/{id}/review', record('PATCH')),
    mockApi.delete('/bookings/{id}/review', record('DELETE')),
  );
  await render(<ReviewScreen id={BOOKING} startDeleting={startDeleting} />, { wrapper: createTestWrapper() });
};

const comment = () => screen.getByLabelText(copy.comment);
const chip = (key: keyof typeof copy.chips) => screen.getByRole('checkbox', { name: copy.chips[key].label });

beforeEach(async () => {
  sent = [];
  await tokens.write({ accessToken: 'a1', refreshToken: 'r1' });
});
afterEach(() => tokens.clear());

describe('ReviewScreen, Leave a review', () => {
  it('starts with no stars, no chips and Submit greyed; the provider is shown', async () => {
    await show();

    expect(await screen.findByText(copy.question)).toBeOnTheScreen();
    expect(await screen.findByText('AC Teknik Jaya')).toBeOnTheScreen();
    expect(screen.queryByText(copy.good)).toBeNull();
    expect(screen.getByRole('button', { name: copy.submit })).toBeDisabled();
  });

  it('four stars: Good, the what-went-well chips with the AC one, and a chip adds its sentence', async () => {
    await show();
    await fireEvent.press(await screen.findByRole('button', { name: '4 stars' }));

    expect(await screen.findByText(copy.ratings.good)).toBeOnTheScreen();
    expect(screen.getByText(copy.good)).toBeOnTheScreen();
    expect(chip('acCold')).toBeOnTheScreen();

    await fireEvent.press(chip('onTime'));
    await fireEvent.press(chip('tidy'));
    await waitFor(() => expect(comment()).toHaveProp('value', 'Arrived on time. Tidy work, left the room clean.'));
    expect(chip('onTime')).toBeChecked();
    expect(screen.getByText('48/1,000')).toBeOnTheScreen();

    // Tapping a ticked chip takes its sentence out.
    await fireEvent.press(chip('onTime'));
    await waitFor(() => expect(comment()).toHaveProp('value', 'Tidy work, left the room clean.'));
    expect(chip('onTime')).not.toBeChecked();
  });

  it('editing a chip’s sentence unticks it; other text doesn’t', async () => {
    await show();
    await fireEvent.press(await screen.findByRole('button', { name: '5 stars' }));
    await fireEvent.press(await screen.findByRole('checkbox', { name: copy.chips.friendly.label }));
    await waitFor(() => expect(chip('friendly')).toBeChecked());

    await fireEvent.changeText(comment(), 'Great! Friendly and polite.');
    await waitFor(() => expect(chip('friendly')).toBeChecked());
    await fireEvent.changeText(comment(), 'Great! Friendly and very polite.');
    await waitFor(() => expect(chip('friendly')).not.toBeChecked());
  });

  it('1–3 stars: what could be better', async () => {
    await show();
    await fireEvent.press(await screen.findByRole('button', { name: '2 stars' }));

    expect(await screen.findByText(copy.bad)).toBeOnTheScreen();
    expect(screen.getByText(copy.ratings.poor)).toBeOnTheScreen();
    expect(chip('priceUp')).toBeOnTheScreen();
    expect(screen.queryByRole('checkbox', { name: copy.chips.onTime.label })).toBeNull();
  });

  it('no AC chip outside AC', async () => {
    await show(aMyReviewState(), { category: aCategory({ slug: 'massage', doerTitle: 'therapist' }) });
    await fireEvent.press(await screen.findByRole('button', { name: '5 stars' }));

    expect(await screen.findByText(copy.good)).toBeOnTheScreen();
    expect(screen.queryByRole('checkbox', { name: copy.chips.acCold.label })).toBeNull();
  });

  it('submits the stars and the comment (or none), then goes back', async () => {
    await show();
    await fireEvent.press(await screen.findByRole('button', { name: '4 stars' }));
    await fireEvent.changeText(comment(), '  Great work  ');
    await fireEvent.press(screen.getByRole('button', { name: copy.submit }));

    await waitFor(() => expect(router.back).toHaveBeenCalled());
    expect(sent).toEqual([{ method: 'POST', body: { rating: 4, comment: 'Great work' } }]);
  });

  it('says why when the review is refused', async () => {
    await show(aMyReviewState(), { answer: () => apiError(422, 'REVIEW_WINDOW_CLOSED') });
    await fireEvent.press(await screen.findByRole('button', { name: '3 stars' }));
    await fireEvent.press(screen.getByRole('button', { name: copy.submit }));

    expect(await screen.findByText(copy.errors.closed)).toBeOnTheScreen();
    expect(router.back).not.toHaveBeenCalled();
  });
});

describe('ReviewScreen, Edit review', () => {
  const mine = () => aMyReviewState({ review: aMyReview() });

  it('opens with the saved stars and comment, the chips whose sentence is in it ticked, and until when', async () => {
    await show(mine());

    expect(await screen.findByText(copy.editTitle)).toBeOnTheScreen();
    await waitFor(() => expect(comment()).toHaveProp('value', 'Fast and tidy. Arrived on time.'));
    expect(screen.getByText(copy.ratings.good)).toBeOnTheScreen();
    expect(chip('onTime')).toBeChecked();
    expect(chip('tidy')).not.toBeChecked();
    expect(screen.getByText('You can edit or delete it until Sun 15 Nov, 13:05.')).toBeOnTheScreen();
  });

  it('saves the changes', async () => {
    await show(mine());
    await fireEvent.press(await screen.findByRole('button', { name: '5 stars' }));
    await fireEvent.press(screen.getByRole('button', { name: copy.save }));

    await waitFor(() => expect(router.back).toHaveBeenCalled());
    expect(sent).toEqual([{ method: 'PATCH', body: { rating: 5, comment: 'Fast and tidy. Arrived on time.' } }]);
  });

  it('deletes after asking', async () => {
    await show(mine());
    await fireEvent.press(await screen.findByRole('button', { name: copy.delete }));

    const sheet = within(await screen.findByTestId('bottom-sheet'));
    expect(sheet.getByText(copy.deleteSheet.title)).toBeOnTheScreen();
    await fireEvent.press(sheet.getByRole('button', { name: copy.deleteSheet.confirm }));
    await waitFor(() => expect(router.back).toHaveBeenCalled());
    expect(sent).toEqual([{ method: 'DELETE', body: null }]);
  });

  it('opened from the detail’s Delete: asks straight away', async () => {
    await show(mine(), { startDeleting: true });

    const sheet = within(await screen.findByTestId('bottom-sheet'));
    expect(sheet.getByText(copy.deleteSheet.title)).toBeOnTheScreen();
    expect(sheet.getByText('It comes off AC Teknik Jaya’s profile. You can write a new one until Mon 14 Dec, 13:05.')).toBeOnTheScreen();
  });

  it('says when the review can no longer be changed', async () => {
    await show(mine(), { answer: () => apiError(422, 'REVIEW_LOCKED') });
    await fireEvent.press(await screen.findByRole('button', { name: copy.save }));

    expect(await screen.findByText(copy.errors.locked)).toBeOnTheScreen();
  });
});
