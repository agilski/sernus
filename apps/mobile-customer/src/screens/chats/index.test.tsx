import { apiError, mockApi } from '@sernus/api-mocks';
import { messages } from '@sernus/i18n';
import { fireEvent, render, screen, within } from '@testing-library/react-native';

import { tokens } from '@/utils/session';
import { aChatSummary, CUSTOMER_ID } from '@/utils/test-chat';
import { createTestWrapper } from '@/utils/test-providers';
import { router } from '@/utils/test-router';
import { server } from '@/utils/test-server';

import { ChatsScreen } from './index';

jest.mock('expo-router', () => jest.requireActual<typeof import('@/utils/test-router')>('@/utils/test-router').expoRouter);
jest.mock('@/utils/clock', () => ({ deviceTimeZone: () => 'Asia/Jakarta' }));
// Sat 14 Nov 2026, 10:30 in Jakarta.
jest.mock('@/hooks/use-now', () => ({ useNow: () => Date.parse('2026-11-14T03:30:00.000Z') }));

const copy = messages.en.customer.chat;
let asked = 0;

const show = async (items: ReturnType<typeof aChatSummary>[] | Response) => {
  server.use(
    mockApi.get('/chats', () => {
      asked += 1;
      return items instanceof Response ? items : { items, nextCursor: null };
    }),
  );
  await render(<ChatsScreen />, { wrapper: createTestWrapper() });
};

beforeEach(async () => {
  asked = 0;
  await tokens.write({ accessToken: 'a1', refreshToken: 'r1' });
});
afterEach(() => tokens.clear());

const loading = messages.en.common.loading;
/** A list that answers only after the test has looked at the loading state. */
const slowList = () => new Promise<{ items: ReturnType<typeof aChatSummary>[]; nextCursor: null }>((resolve) => setTimeout(() => resolve({ items: [], nextCursor: null }), 1500));

describe('ChatsScreen (C07 Chats / All)', () => {
  it('shows each thread: initials, provider, time, who wrote last and the unread count', async () => {
    const today = aChatSummary({ id: '0190a000-0000-7000-8000-0000000000a1' });
    const yesterday = aChatSummary({
      id: '0190a000-0000-7000-8000-0000000000a2',
      provider: { name: 'Pijat Sehat Bekasi' },
      lastMessage: { id: '0190a000-0000-7000-8000-0000000000f2', kind: 'text', body: 'Of course. Home visits start from Rp 120.000.', senderId: '0190a000-0000-7000-8000-0000000000e5', senderName: 'Nadia Putri', senderRole: 'owner', sentAt: '2026-11-13T12:30:00.000Z' },
      unreadCount: 1,
    });
    const older = aChatSummary({
      id: '0190a000-0000-7000-8000-0000000000a3',
      provider: { name: 'Gemilang Event Services' },
      lastMessage: { id: '0190a000-0000-7000-8000-0000000000f3', kind: 'text', body: 'Thanks! I will book again next month.', senderId: CUSTOMER_ID, senderName: 'Tara Anindya', senderRole: 'customer', sentAt: '2026-11-03T18:00:00.000Z' },
      unreadCount: 0,
    });
    await show([today, yesterday, older]);

    const first = within(await screen.findByTestId(`chat-${today.id}`));
    expect(first.getByText('Sejuk Abadi AC')).toBeOnTheScreen();
    expect(first.getByText('SA', { includeHiddenElements: true })).toBeOnTheScreen();
    expect(first.getByText('10:06')).toBeOnTheScreen();
    expect(first.getByText('Rudi: I am on the way, see you around 10:20.')).toBeOnTheScreen();
    expect(first.getByText('2')).toBeOnTheScreen();
    expect(first.getByLabelText('2 unread messages')).toBeOnTheScreen();

    const second = within(screen.getByTestId(`chat-${yesterday.id}`));
    expect(second.getByText(copy.yesterday)).toBeOnTheScreen();
    expect(second.getByText('Nadia: Of course. Home visits start from Rp 120.000.')).toBeOnTheScreen();

    const third = within(screen.getByTestId(`chat-${older.id}`));
    expect(third.getByText('4 Nov')).toBeOnTheScreen();
    expect(third.getByText('You: Thanks! I will book again next month.')).toBeOnTheScreen();
    expect(third.queryByLabelText(/unread/)).toBeNull();
  });

  it('words a last message with no text: a photo, a booking update', async () => {
    const photo = aChatSummary({ id: '0190a000-0000-7000-8000-0000000000a1', lastMessage: { id: '0190a000-0000-7000-8000-0000000000f1', kind: 'photo', body: null, senderId: CUSTOMER_ID, senderName: 'Tara Anindya', senderRole: 'customer', sentAt: '2026-11-14T03:00:00.000Z' } });
    const auto = aChatSummary({ id: '0190a000-0000-7000-8000-0000000000a2', lastMessage: { id: '0190a000-0000-7000-8000-0000000000f2', kind: 'status', body: null, senderId: null, senderName: null, senderRole: null, sentAt: '2026-11-14T02:00:00.000Z' } });
    await show([photo, auto]);
    expect(await screen.findByText(`You: ${copy.lastPhoto}`)).toBeOnTheScreen();
    expect(screen.getByText(copy.lastBooking)).toBeOnTheScreen();
  });

  it('opens a thread', async () => {
    const thread = aChatSummary();
    await show([thread]);
    await fireEvent.press(await screen.findByTestId(`chat-${thread.id}`));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/chat/[id]', params: { id: thread.id } });
  });

  it('empty: No chats yet, with Find a provider (C07 Chats / Empty)', async () => {
    await show([]);
    expect(await screen.findByText(copy.empty.title)).toBeOnTheScreen();
    expect(screen.getByText(copy.empty.body)).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: copy.empty.findProvider }));
    expect(router.navigate).toHaveBeenCalledWith('/providers');
  });

  it('a failed load offers Try again', async () => {
    await show(apiError(500, 'INTERNAL'));
    expect(await screen.findByText(copy.loadFailed)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: copy.tryAgain })).toBeOnTheScreen();
  });

  it('while the list loads: nothing for 300 ms, then a skeleton of the rows (no spinner)', async () => {
    server.use(mockApi.get('/chats', slowList));
    await render(<ChatsScreen />, { wrapper: createTestWrapper() });
    expect(screen.queryByLabelText(loading)).toBeNull();
    expect(await screen.findByLabelText(loading, {}, { timeout: 1000 })).toBeOnTheScreen();
    expect(screen.getAllByRole('progressbar')).toHaveLength(1);
  });

  it('Try again after a failed load shows the skeleton while it loads again', async () => {
    await show(apiError(500, 'INTERNAL'));
    await screen.findByRole('button', { name: copy.tryAgain });
    server.use(mockApi.get('/chats', slowList));
    await fireEvent.press(screen.getByRole('button', { name: copy.tryAgain }));
    expect(await screen.findByLabelText(loading, {}, { timeout: 1000 })).toBeOnTheScreen();
    expect(screen.queryByText(copy.loadFailed)).toBeNull();
  });
});

describe('ChatsScreen, guest', () => {
  beforeEach(() => tokens.clear());

  it('asks the guest to log in, without asking the API', async () => {
    await show([aChatSummary()]);
    expect(await screen.findByText(copy.guest.title)).toBeOnTheScreen();
    expect(screen.getByText(copy.guest.body)).toBeOnTheScreen();
    expect(screen.getByText(copy.title)).toBeOnTheScreen();
    expect(asked).toBe(0);

    const logIns = screen.getAllByRole('button', { name: copy.guest.logIn });
    expect(logIns).toHaveLength(2);
    await fireEvent.press(logIns[1]!);
    expect(router.push).toHaveBeenLastCalledWith('/log-in');
    await fireEvent.press(screen.getByRole('button', { name: copy.guest.createAccount }));
    expect(router.push).toHaveBeenLastCalledWith('/sign-up');
  });
});
