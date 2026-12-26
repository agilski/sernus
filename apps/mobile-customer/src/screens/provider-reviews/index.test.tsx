import { apiError, mockApi } from '@sernus/api-mocks';
import { messages } from '@sernus/i18n';
import { fireEvent, render, screen } from '@testing-library/react-native';

import { PROVIDER, REVIEW_2, aProfile, aReview, aReviewPage } from '@/utils/test-catalog';
import { createTestWrapper } from '@/utils/test-providers';
import { server } from '@/utils/test-server';

import { ProviderReviewsScreen } from './index';

jest.mock('expo-router', () => jest.requireActual<typeof import('@/utils/test-router')>('@/utils/test-router').expoRouter);

const copy = messages.en.customer.providerProfile.reviewsPage;
const summary = { average: 4.9, count: 128, breakdown: { 5: 112, 4: 12, 3: 3, 2: 1, 1: 0 } };

describe('ProviderReviewsScreen', () => {
  it('shows the summary with a count per star, the reviews newest first, and filters by stars', async () => {
    const asked: (string | null)[] = [];
    server.use(
      mockApi.get('/providers/{id}', aProfile({ rating: { average: 4.9, count: 128 } })),
      mockApi.get('/providers/{id}/reviews', ({ query }) => {
        asked.push(query.get('stars'));
        return query.get('stars') === '4'
          ? aReviewPage([aReview({ id: REVIEW_2, rating: 4, authorName: 'Dewi K.', reply: { text: 'Sorry about the delay.', at: '2026-11-07T03:00:00.000Z', editedAt: null } })], { summary })
          : aReviewPage([aReview()], { summary });
      }),
    );
    await render(<ProviderReviewsScreen id={PROVIDER} />, { wrapper: createTestWrapper() });

    expect(await screen.findByText('Reviews · AC Teknik Jaya')).toBeOnTheScreen();
    expect(await screen.findByText('Andi P.')).toBeOnTheScreen();
    expect(screen.getByText('4.9')).toBeOnTheScreen();
    expect(screen.getByText('128 reviews')).toBeOnTheScreen();
    expect(screen.getByText('112')).toBeOnTheScreen();
    expect(screen.getByText(copy.newestFirst)).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('radio', { name: '4 stars' }));
    expect(await screen.findByText('Dewi K.')).toBeOnTheScreen();
    expect(screen.getByText('12 reviews with 4 stars')).toBeOnTheScreen();
    expect(screen.getByText('Reply from AC Teknik Jaya')).toBeOnTheScreen();
    expect(asked).toEqual(['all', '4']);
  });

  it('says when no review has that rating', async () => {
    server.use(
      mockApi.get('/providers/{id}', aProfile({ rating: { average: 5, count: 1 } })),
      mockApi.get('/providers/{id}/reviews', ({ query }) => (query.get('stars') === '3_and_below' ? aReviewPage([], { summary }) : aReviewPage([aReview()], { summary }))),
    );
    await render(<ProviderReviewsScreen id={PROVIDER} />, { wrapper: createTestWrapper() });
    await fireEvent.press(await screen.findByRole('radio', { name: copy.threeAndBelow }));
    expect(await screen.findByText(copy.none)).toBeOnTheScreen();
  });

  it('offers Try again when the reviews can’t load', async () => {
    server.use(mockApi.get('/providers/{id}', aProfile()), mockApi.get('/providers/{id}/reviews', () => apiError(500, 'INTERNAL')));
    await render(<ProviderReviewsScreen id={PROVIDER} />, { wrapper: createTestWrapper() });
    expect(await screen.findByText(copy.loadFailed)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: messages.en.customer.providerProfile.tryAgain })).toBeOnTheScreen();
  });
});
