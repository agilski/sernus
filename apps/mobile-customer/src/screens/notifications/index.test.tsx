import { apiError, mockApi } from '@sernus/api-mocks';
import type { NotificationView } from '@sernus/contracts';
import { messages } from '@sernus/i18n';
import { colors } from '@sernus/ui-tokens';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';

import { tokens } from '@/utils/session';
import { aNotification } from '@/utils/test-notifications';
import { createTestWrapper } from '@/utils/test-providers';
import { router } from '@/utils/test-router';
import { server } from '@/utils/test-server';

import { NotificationsScreen } from './index';

jest.mock('expo-router', () => jest.requireActual<typeof import('@/utils/test-router')>('@/utils/test-router').expoRouter);
jest.mock('@/utils/clock', () => ({ deviceTimeZone: () => 'Asia/Jakarta' }));
// Sat 14 Nov 2026, 10:30 in Jakarta.
jest.mock('@/hooks/use-now', () => ({ useNow: () => Date.parse('2026-11-14T03:30:00.000Z') }));

const copy = messages.en.customer.notifications;
const BOOKING = '0190a000-0000-7000-8000-0000000000d1';
let reads: unknown[] = [];

const show = async (items: NotificationView[] | Response) => {
  server.use(
    mockApi.get('/notifications', () => (items instanceof Response ? items : { items, nextCursor: null })),
    mockApi.get('/notifications/summary', { bellCount: 0, dots: {} }),
    mockApi.post('/notifications/read', async ({ body }) => {
      reads.push(await body());
      return { bellCount: 0, dots: {} };
    }),
  );
  await render(<NotificationsScreen />, { wrapper: createTestWrapper() });
};

beforeEach(async () => {
  reads = [];
  await tokens.write({ accessToken: 'a1', refreshToken: 'r1' });
});
afterEach(() => tokens.clear());

const loading = messages.en.common.loading;
/** A list that answers only after the test has looked at the loading state. */
const slowList = () => new Promise<{ items: NotificationView[]; nextCursor: null }>((resolve) => setTimeout(() => resolve({ items: [], nextCursor: null }), 1500));

describe('NotificationsScreen (C05 Notifications / List)', () => {
  it('shows each line with its age; unread lines are highlighted with a dot', async () => {
    const chat = aNotification({ id: '0190a000-0000-7000-8000-0000000000f1' });
    const soon = aNotification({ id: '0190a000-0000-7000-8000-0000000000f2', category: 'booking', title: 'Your booking starts soon', body: 'AC Teknik Jaya comes at 14:00 (SRN-2611-4821).', link: { type: 'booking', id: BOOKING }, createdAt: '2026-11-14T01:30:00.000Z' });
    const reply = aNotification({ id: '0190a000-0000-7000-8000-0000000000f3', category: 'review', title: 'AC Teknik Jaya replied to your review', body: 'About your AC cleaning.', createdAt: '2026-11-13T09:00:00.000Z', readAt: '2026-11-13T10:00:00.000Z' });
    const onTheWay = aNotification({ id: '0190a000-0000-7000-8000-0000000000f4', category: 'job', title: 'Rudi is on the way', body: 'Track their live location.', createdAt: '2026-11-12T03:00:00.000Z', readAt: '2026-11-12T03:05:00.000Z' });
    await show([chat, soon, reply, onTheWay]);

    const first = within(await screen.findByTestId(`notification-${chat.id}`));
    expect(first.getByText('New message from AC Teknik Jaya')).toBeOnTheScreen();
    expect(first.getByText('“Rudi will be there at 14:00. See you!”')).toBeOnTheScreen();
    expect(first.getByText('2 min ago')).toBeOnTheScreen();
    expect(first.getByLabelText(copy.unread)).toBeOnTheScreen();
    expect(screen.getByTestId(`notification-${chat.id}`)).toHaveStyle({ backgroundColor: colors.brand.primaryLight });

    expect(within(screen.getByTestId(`notification-${soon.id}`)).getByText('2 hours ago')).toBeOnTheScreen();
    const read = within(screen.getByTestId(`notification-${reply.id}`));
    expect(read.getByText(copy.time.yesterday)).toBeOnTheScreen();
    expect(read.queryByLabelText(copy.unread)).toBeNull();
    expect(screen.getByTestId(`notification-${reply.id}`)).toHaveStyle({ backgroundColor: colors.neutral.white });
    expect(within(screen.getByTestId(`notification-${onTheWay.id}`)).getByText('12 Nov')).toBeOnTheScreen();
  });

  it('tapping an unread line marks it read and opens what it is about', async () => {
    const line = aNotification({ category: 'booking', link: { type: 'booking', id: BOOKING } });
    await show([line]);
    await fireEvent.press(await screen.findByTestId(`notification-${line.id}`));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/booking/[id]', params: { id: BOOKING } });
    await waitFor(() => expect(reads).toEqual([{ ids: [line.id] }]));
  });

  it('tapping a read line just opens it', async () => {
    const line = aNotification({ readAt: '2026-11-14T03:29:00.000Z' });
    await show([line]);
    await fireEvent.press(await screen.findByTestId(`notification-${line.id}`));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/chat/[id]', params: { id: line.link.id } });
    expect(reads).toEqual([]);
  });

  it('empty: No notifications yet', async () => {
    await show([]);
    expect(await screen.findByText(copy.empty.title)).toBeOnTheScreen();
    expect(screen.getByText(copy.empty.body)).toBeOnTheScreen();
  });

  it('a failed load offers Try again', async () => {
    await show(apiError(500, 'INTERNAL'));
    expect(await screen.findByText(copy.loadFailed)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: copy.tryAgain })).toBeOnTheScreen();
  });

  it('while the list loads: nothing for 300 ms, then a skeleton of the rows (no spinner)', async () => {
    server.use(mockApi.get('/notifications', slowList), mockApi.get('/notifications/summary', { bellCount: 0, dots: {} }));
    await render(<NotificationsScreen />, { wrapper: createTestWrapper() });
    expect(screen.queryByLabelText(loading)).toBeNull();
    expect(await screen.findByLabelText(loading, {}, { timeout: 1000 })).toBeOnTheScreen();
    expect(screen.getAllByRole('progressbar')).toHaveLength(1);
    expect(screen.getByRole('header', { name: copy.title })).toBeOnTheScreen();
  });

  it('Try again after a failed load shows the skeleton while it loads again', async () => {
    await show(apiError(500, 'INTERNAL'));
    await screen.findByRole('button', { name: copy.tryAgain });
    server.use(mockApi.get('/notifications', slowList));
    await fireEvent.press(screen.getByRole('button', { name: copy.tryAgain }));
    expect(await screen.findByLabelText(loading, {}, { timeout: 1000 })).toBeOnTheScreen();
    expect(screen.queryByText(copy.loadFailed)).toBeNull();
  });

  it('Back leaves the list', async () => {
    await show([]);
    await fireEvent.press(await screen.findByRole('button', { name: copy.back }));
    expect(router.back).toHaveBeenCalled();
  });
});
