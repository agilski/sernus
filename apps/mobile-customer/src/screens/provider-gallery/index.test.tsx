import { mockApi } from '@sernus/api-mocks';
import { messages } from '@sernus/i18n';
import { fireEvent, render, screen, within } from '@testing-library/react-native';

import { PROVIDER, aProfile } from '@/utils/test-catalog';
import { createTestWrapper } from '@/utils/test-providers';
import { server } from '@/utils/test-server';

import { ProviderGalleryScreen } from './index';

jest.mock('expo-router', () => jest.requireActual<typeof import('@/utils/test-router')>('@/utils/test-router').expoRouter);

const copy = messages.en.customer.providerProfile.galleryPage;
const photo = (n: number) => ({ id: `0190a000-0000-7000-8000-${String(800 + n).padStart(12, '0')}`, url: `https://files.test/${n}`, thumbnailUrl: null });

describe('ProviderGalleryScreen', () => {
  it('shows 12 photos at a time, then the rest with Load more, and opens one full size', async () => {
    server.use(mockApi.get('/providers/{id}', aProfile({ photos: { cover: null, profile: null, gallery: Array.from({ length: 15 }, (_, i) => photo(i + 1)) } })));
    await render(<ProviderGalleryScreen id={PROVIDER} />, { wrapper: createTestWrapper() });

    expect(await screen.findByText('Gallery · AC Teknik Jaya')).toBeOnTheScreen();
    expect(screen.getByText('15 photos from AC Teknik Jaya. Tap a photo to see it full size.')).toBeOnTheScreen();
    expect(screen.getAllByRole('imagebutton')).toHaveLength(12);
    expect(screen.getByText('Showing 12 of 15')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: copy.loadMore }));
    expect(screen.getAllByRole('imagebutton')).toHaveLength(15);
    expect(screen.queryByRole('button', { name: copy.loadMore })).toBeNull();

    await fireEvent.press(screen.getByRole('imagebutton', { name: 'Photo 3 of 15' }));
    const viewer = within(screen.getByTestId('photo-viewer'));
    expect(viewer.getByText('3 of 15')).toBeOnTheScreen();
    await fireEvent.press(viewer.getByRole('button', { name: copy.close }));
    expect(screen.queryByTestId('photo-viewer')).toBeNull();
  });
});
