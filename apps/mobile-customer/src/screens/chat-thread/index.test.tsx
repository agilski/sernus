import { apiError, mockApi } from '@sernus/api-mocks';
import { SocketEvent, type ChatMessage, type ChatThread } from '@sernus/contracts';
import { messages } from '@sernus/i18n';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import * as ImagePicker from 'expo-image-picker';
import { http, HttpResponse } from 'msw';

import { tokens } from '@/utils/session';
import { aMedia } from '@/utils/test-bookings';
import { aCategory, aProfile, MASSAGE } from '@/utils/test-catalog';
import { aChatBooking, aChatMessage, aChatThread, aMessagePage, fromSiti, ORG_ID, RUDI_ID, THREAD_ID } from '@/utils/test-chat';
import { atFontScale } from '@/utils/test-font-scale';
import { createTestWrapper } from '@/utils/test-providers';
import { fakeRealtime } from '@/utils/test-realtime';
import { router } from '@/utils/test-router';
import { server } from '@/utils/test-server';

import { ChatThreadScreen } from './index';

jest.mock('expo-router', () => jest.requireActual<typeof import('@/utils/test-router')>('@/utils/test-router').expoRouter);
jest.mock('@/utils/clock', () => ({ deviceTimeZone: () => 'Asia/Jakarta' }));
// Sat 14 Nov 2026, 10:30 in Jakarta.
jest.mock('@/hooks/use-now', () => ({ useNow: () => Date.parse('2026-11-14T03:30:00.000Z') }));
jest.mock('expo-image-picker', () => ({
  requestCameraPermissionsAsync: jest.fn(async () => ({ granted: true })),
  launchCameraAsync: jest.fn(),
  launchImageLibraryAsync: jest.fn(),
}));
let mockKey = 0;
jest.mock('expo-crypto', () => ({ randomUUID: () => `key-${++mockKey}` }));

const copy = messages.en.customer.chat;
const STORAGE = 'https://storage.example.test/upload';
const MEDIA = '0190a000-0000-7000-8000-0000000000e9';

let sent: { key: string | null; body: unknown }[] = [];
let reads: string[] = [];

const rudi = (over: Partial<ChatMessage> = {}) => aChatMessage({ sender: { userId: RUDI_ID, name: 'Rudi Alamsyah', role: 'operator' }, body: 'I am on the way, see you around 10:20.', sentAt: '2026-11-14T03:06:00.000Z', ...over });

const show = async ({
  thread = aChatThread(),
  items = [] as ChatMessage[],
  send,
  category = aCategory(),
  slow,
}: { thread?: ChatThread; items?: ChatMessage[]; send?: (n: number) => Response | ChatMessage; category?: ReturnType<typeof aCategory>; slow?: 'thread' | 'messages' } = {}) => {
  // A slow answer comes only after the test has looked at the loading state.
  const later = <T,>(value: T) => () => new Promise<T>((resolve) => setTimeout(() => resolve(value), 1500));
  server.use(
    mockApi.get('/chats/{id}', slow === 'thread' ? later(thread) : thread),
    mockApi.get('/chats/{id}/messages', slow === 'messages' ? later(aMessagePage(items)) : aMessagePage(items)),
    mockApi.get('/providers/{id}', aProfile({ id: ORG_ID, name: thread.provider.name ?? '', categoryId: category.id })),
    mockApi.get('/categories', [category]),
    mockApi.post('/chats/{id}/read', async ({ body }) => {
      reads.push((await body()).messageId);
      return undefined;
    }),
    mockApi.post('/chats/{id}/messages', async ({ request, body }) => {
      const read = await body();
      sent.push({ key: request.headers.get('Idempotency-Key'), body: read });
      if (send) return send(sent.length);
      return aChatMessage({ body: read.kind === 'text' ? read.body : null, sentAt: '2026-11-14T03:30:00.000Z' });
    }),
  );
  await render(<ChatThreadScreen id={THREAD_ID} />, { wrapper: createTestWrapper() });
};

const type = async (text: string) => fireEvent.changeText(await screen.findByPlaceholderText(copy.thread.placeholder), text);
const pressSend = () => fireEvent.press(screen.getByRole('button', { name: copy.thread.send }));

beforeEach(async () => {
  mockKey = 0;
  sent = [];
  reads = [];
  await tokens.write({ accessToken: 'a1', refreshToken: 'r1' });
});
afterEach(() => tokens.clear());

describe('ChatThreadScreen, loading', () => {
  const loading = messages.en.common.loading;

  it('while the messages load: the header and message bar stay, the messages are a skeleton after 300 ms', async () => {
    await show({ slow: 'messages' });
    expect(await screen.findByText('Sejuk Abadi AC')).toBeOnTheScreen();
    expect(screen.queryByLabelText(loading)).toBeNull();
    expect(await screen.findByLabelText(loading, {}, { timeout: 1000 })).toBeOnTheScreen();
    expect(screen.getByPlaceholderText(copy.thread.placeholder)).toBeOnTheScreen();
  });

  it('while the thread itself loads: Back and a skeleton of the messages', async () => {
    await show({ slow: 'thread' });
    expect(screen.getByRole('button', { name: copy.thread.back })).toBeOnTheScreen();
    expect(await screen.findByLabelText(loading, {}, { timeout: 1000 })).toBeOnTheScreen();
  });
});

describe('ChatThreadScreen, header and booking strip', () => {
  it('names the provider and the operator in the chat, with the open booking and View booking', async () => {
    await show({ thread: aChatThread({ operators: [{ userId: RUDI_ID, name: 'Rudi Alamsyah' }], openBooking: aChatBooking() }) });
    expect(await screen.findByText('Sejuk Abadi AC')).toBeOnTheScreen();
    expect(await screen.findByText('Rudi Alamsyah (technician) is in this chat')).toBeOnTheScreen();
    expect(screen.getByText('Booked')).toBeOnTheScreen();
    expect(screen.getByText('AC service · Sat 14 Nov, 10:30')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: copy.thread.viewBooking }));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/booking/[id]', params: { id: aChatBooking().id } });
  });

  it('without an operator, shows the category; without a booking, No booking yet and Book now', async () => {
    await show({ thread: aChatThread({ provider: { name: 'Pijat Sehat Bekasi' } }), category: aCategory({ id: MASSAGE, name: { en: 'Massage' }, doerTitle: 'therapist' }) });
    expect(await screen.findByText('Massage')).toBeOnTheScreen();
    expect(screen.getByText(copy.thread.noBooking)).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: copy.thread.bookNow }));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/book/[id]', params: { id: ORG_ID } });
  });

  it('shows the tip in a thread with no messages yet (C07 New from provider profile)', async () => {
    await show();
    expect(await screen.findByText(copy.thread.intro)).toBeOnTheScreen();
  });
});

describe('ChatThreadScreen, messages', () => {
  it('shows day rows, your bubbles, named bubbles, booking cards and automatic lines', async () => {
    const booking = aChatBooking();
    await show({
      thread: aChatThread({ openBooking: booking }),
      items: [
        aChatMessage({ body: 'Hi, do you service split AC?', sentAt: '2026-11-12T07:02:00.000Z' }),
        fromSiti({ sentAt: '2026-11-12T07:10:00.000Z' }),
        aChatMessage({ kind: 'booking_card', sender: null, body: null, booking, sentAt: '2026-11-12T07:20:00.000Z' }),
        aChatMessage({ kind: 'status', sender: null, body: null, status: { event: 'operator_joined', bookingId: booking.id, to: null, actorKind: null, name: 'Rudi Alamsyah' }, sentAt: '2026-11-12T07:31:00.000Z' }),
        aChatMessage({ kind: 'status', sender: null, body: null, status: { event: 'booking_status', bookingId: booking.id, to: 'on_the_way', actorKind: 'member', name: 'Rudi Alamsyah' }, sentAt: '2026-11-14T03:05:00.000Z' }),
        rudi(),
      ],
    });

    expect(await screen.findByText('Thu 12 Nov')).toBeOnTheScreen();
    expect(screen.getByText(copy.today)).toBeOnTheScreen();
    expect(screen.getByText('Hi, do you service split AC?')).toBeOnTheScreen();
    expect(screen.getByText('14:02')).toBeOnTheScreen();
    expect(screen.getByText('Siti · Admin')).toBeOnTheScreen();
    expect(screen.getByText('Rudi · Technician')).toBeOnTheScreen();
    expect(screen.getByText(copy.thread.card.created)).toBeOnTheScreen();
    expect(screen.getAllByText('AC service · Sat 14 Nov, 10:30').length).toBeGreaterThan(1);
    expect(screen.getByText('Rudi Alamsyah (technician) joined the chat')).toBeOnTheScreen();
    expect(screen.getByText('Rudi is on the way.')).toBeOnTheScreen();
    expect(screen.queryByText(copy.thread.intro)).toBeNull();
  });

  it('marks the thread read up to the newest message, and again when one arrives', async () => {
    const last = rudi();
    await show({ items: [fromSiti({ sentAt: '2026-11-14T03:00:00.000Z' }), last] });
    await waitFor(() => expect(reads).toEqual([last.id]));

    const next = fromSiti({ body: 'Rudi will be there soon.', sentAt: '2026-11-14T03:31:00.000Z' });
    fakeRealtime.emit(SocketEvent.MessageSent, next);
    expect(await screen.findByText('Rudi will be there soon.')).toBeOnTheScreen();
    await waitFor(() => expect(reads).toEqual([last.id, next.id]));
  });

  it('your own newest message moves no read mark: it follows the newest from someone else', async () => {
    const theirs = fromSiti({ sentAt: '2026-11-14T03:00:00.000Z' });
    await show({ items: [theirs, aChatMessage({ sentAt: '2026-11-14T03:10:00.000Z' })] });
    await waitFor(() => expect(reads).toEqual([theirs.id]));
    await type('Thanks');
    await pressSend();
    await waitFor(() => expect(screen.queryByText(copy.thread.sending)).toBeNull());
    expect(reads).toEqual([theirs.id]);
  });
});

describe('ChatThreadScreen, sending', () => {
  it('sends a text with its own key, clears the field and shows the message', async () => {
    await show();
    await type('Is there parking near the house?');
    await pressSend();
    // The pending bubble is swapped for the sent message: check the text once that has happened.
    await waitFor(() => expect(sent).toHaveLength(1));
    await waitFor(() => expect(screen.queryByText(copy.thread.sending)).toBeNull());
    expect(screen.getByText('Is there parking near the house?')).toBeOnTheScreen();
    expect(sent).toEqual([{ key: 'key-1', body: { kind: 'text', body: 'Is there parking near the house?', confirmContact: false } }]);
    expect(screen.getByPlaceholderText(copy.thread.placeholder).props.value).toBe('');
  });

  it('Send stays off while the field is empty', async () => {
    await show();
    await type('   ');
    expect(screen.getByRole('button', { name: copy.thread.send })).toBeDisabled();
    // Typed text follows the phone's text size up to the app's cap.
    await atFontScale(2, () => expect(screen.getByPlaceholderText(copy.thread.placeholder).props.allowFontScaling).toBe(false));
  });

  it('asks before sending contact details, then sends anyway when told', async () => {
    await show({ send: (n) => (n === 1 ? apiError(422, 'CONTACT_DETAILS') : aChatMessage({ body: 'Call me on 0812 3456 7890' })) });
    await type('Call me on 0812 3456 7890');
    await pressSend();
    expect(await screen.findByText(copy.thread.contact.title)).toBeOnTheScreen();
    expect(screen.getByText(copy.thread.contact.body)).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('button', { name: copy.thread.contact.send }));
    // The pending bubble is swapped for the sent message: check the text once that has happened.
    await waitFor(() => expect(sent).toHaveLength(2));
    await waitFor(() => expect(screen.queryByText(copy.thread.sending)).toBeNull());
    expect(screen.getByText('Call me on 0812 3456 7890')).toBeOnTheScreen();
    expect(sent.map((s) => s.body)).toEqual([
      { kind: 'text', body: 'Call me on 0812 3456 7890', confirmContact: false },
      { kind: 'text', body: 'Call me on 0812 3456 7890', confirmContact: true },
    ]);
    expect(sent[1]!.key).not.toBe(sent[0]!.key);
  });

  it('Cancel on the contact warning puts the message back in the field', async () => {
    await show({ send: () => apiError(422, 'CONTACT_DETAILS') });
    await type('wa.me/6281234567890');
    await pressSend();
    await fireEvent.press(await screen.findByRole('button', { name: copy.thread.contact.cancel }));
    expect(screen.getByPlaceholderText(copy.thread.placeholder).props.value).toBe('wa.me/6281234567890');
  });

  it('a message that didn’t go says Not sent; tapping it sends again with the same key', async () => {
    await show({ send: (n) => (n === 1 ? apiError(500, 'INTERNAL') : aChatMessage({ body: 'See you' })) });
    await type('See you');
    await pressSend();
    await fireEvent.press(await screen.findByRole('button', { name: copy.thread.notSent }));
    await waitFor(() => expect(screen.queryByText(copy.thread.notSent)).toBeNull());
    expect(sent.map((s) => s.key)).toEqual(['key-1', 'key-1']);
  });

  it('a banned customer is told they can’t send', async () => {
    await show({ send: () => apiError(403, 'CUSTOMER_BANNED') });
    await type('Hello');
    await pressSend();
    expect(await screen.findByText(copy.thread.errors.banned)).toBeOnTheScreen();
  });
});

describe('ChatThreadScreen, photos', () => {
  const ready = () =>
    server.use(
      mockApi.post('/media/uploads', { mediaId: MEDIA, url: STORAGE, fields: {}, expiresAt: '2026-11-14T04:00:00.000Z' }),
      http.post(STORAGE, () => new HttpResponse(null, { status: 204 })),
      mockApi.post('/media/{id}/confirm', aMedia({ id: MEDIA, status: 'ready' })),
    );

  it('Send a photo: from the gallery, uploads it and sends it as a photo message', async () => {
    jest.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValue({ canceled: false, assets: [{ uri: 'file:///leak.jpg', mimeType: 'image/jpeg', fileSize: 200_000, width: 1, height: 1 }] } as never);
    await show();
    ready();
    await fireEvent.press(await screen.findByRole('button', { name: copy.thread.attach }));
    expect(screen.getByText(copy.thread.photoSheet.title)).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: copy.thread.photoSheet.chooseGallery }));
    await waitFor(() => expect(sent).toEqual([{ key: 'key-1', body: { kind: 'photo', mediaId: MEDIA, body: null, confirmContact: false } }]));
  });

  it('a photo that didn’t go says Not sent; tapping it tries again without uploading twice', async () => {
    jest.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValue({ canceled: false, assets: [{ uri: 'file:///leak.jpg', mimeType: 'image/jpeg', fileSize: 200_000, width: 1, height: 1 }] } as never);
    let uploads = 0;
    await show({ send: (n) => (n === 1 ? apiError(500, 'INTERNAL') : aChatMessage({ kind: 'photo', body: null })) });
    ready();
    server.use(
      mockApi.post('/media/uploads', () => {
        uploads += 1;
        return { mediaId: MEDIA, url: STORAGE, fields: {}, expiresAt: '2026-11-14T04:00:00.000Z' };
      }),
    );
    await fireEvent.press(await screen.findByRole('button', { name: copy.thread.attach }));
    await fireEvent.press(screen.getByRole('button', { name: copy.thread.photoSheet.chooseGallery }));
    await fireEvent.press(await screen.findByRole('button', { name: copy.thread.notSent }));
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(uploads).toBe(1);
  });

  it('refuses a photo over 10 MB before uploading', async () => {
    jest.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValue({ canceled: false, assets: [{ uri: 'file:///big.jpg', mimeType: 'image/jpeg', fileSize: 11 * 1024 * 1024, width: 1, height: 1 }] } as never);
    await show();
    await fireEvent.press(await screen.findByRole('button', { name: copy.thread.attach }));
    await fireEvent.press(screen.getByRole('button', { name: copy.thread.photoSheet.chooseGallery }));
    expect(await screen.findByText(copy.thread.errors.tooBig)).toBeOnTheScreen();
    expect(sent).toEqual([]);
  });

  it('opens a photo in the viewer with who sent it and when', async () => {
    const photo = aChatMessage({ kind: 'photo', body: null, sentAt: '2026-11-14T01:26:00.000Z', photo: { id: MEDIA, status: 'ready', url: 'https://cdn.example.test/p.jpg', thumbnailUrl: 'https://cdn.example.test/t.jpg', urlExpiresAt: '2026-11-14T05:00:00.000Z' } });
    await show({ items: [photo] });
    await fireEvent.press(await screen.findByRole('button', { name: copy.thread.openPhoto }));
    const viewer = within(await screen.findByTestId('photo-viewer'));
    expect(viewer.getByText(copy.thread.viewer.you)).toBeOnTheScreen();
    expect(viewer.getByText('Today, 08:26')).toBeOnTheScreen();
  });
});
