import type { ChatBookingCard, ChatMessage, ChatMessagePage, ChatThread, ChatThreadSummary } from '@sernus/contracts';

/** Chat test data (C07), built per test. The customer reading is `CUSTOMER_ID`. */
export const CUSTOMER_ID = '0190a000-0000-7000-8000-0000000000c1';
export const THREAD_ID = '0190a000-0000-7000-8000-0000000000aa';
export const ORG_ID = '0190a000-0000-7000-8000-00000000000b';
export const RUDI_ID = '0190a000-0000-7000-8000-0000000000e1';
export const SITI_ID = '0190a000-0000-7000-8000-0000000000e2';

let seq = 0;
/** A fresh id that sorts after every earlier one (UUIDv7 order, as the API's). */
export const nextMessageId = () => `0190a000-0000-7000-8000-${String(++seq).padStart(12, '0')}`;

export const aChatBooking = (over: Partial<ChatBookingCard> = {}): ChatBookingCard => ({
  id: '0190a000-0000-7000-8000-0000000000d1',
  referenceNo: 'SRN-2611-0042',
  serviceTitle: 'AC service',
  status: 'booked',
  startsAt: '2026-11-14T03:30:00.000Z',
  endsAt: '2026-11-14T05:30:00.000Z',
  allDay: false,
  ...over,
});

export const aChatThread = (over: Partial<ChatThread> = {}): ChatThread => ({
  id: THREAD_ID,
  orgId: ORG_ID,
  provider: { name: 'Sejuk Abadi AC' },
  customer: { userId: CUSTOMER_ID, name: 'Tara Anindya' },
  canSend: true,
  readUntil: null,
  openBooking: null,
  operators: [],
  ...over,
});

export const aChatMessage = (over: Partial<ChatMessage> = {}): ChatMessage => ({
  id: nextMessageId(),
  conversationId: THREAD_ID,
  kind: 'text',
  sentAt: '2026-11-12T07:02:00.000Z',
  sender: { userId: CUSTOMER_ID, name: 'Tara Anindya', role: 'customer' },
  body: 'Hi, do you service split AC?',
  photo: null,
  status: null,
  booking: null,
  ...over,
});

/** A message from the business's Admin. */
export const fromSiti = (over: Partial<ChatMessage> = {}) => aChatMessage({ sender: { userId: SITI_ID, name: 'Siti Rahma', role: 'admin' }, body: 'Hi Tara, yes we do.', ...over });

export const aMessagePage = (items: ChatMessage[], hasMore = false): ChatMessagePage => ({ items, hasMore });

export const aChatSummary = (over: Partial<ChatThreadSummary> = {}): ChatThreadSummary => ({
  id: THREAD_ID,
  orgId: ORG_ID,
  provider: { name: 'Sejuk Abadi AC' },
  customer: { userId: CUSTOMER_ID, name: 'Tara Anindya' },
  lastMessage: { id: nextMessageId(), kind: 'text', body: 'I am on the way, see you around 10:20.', senderId: RUDI_ID, senderName: 'Rudi Alamsyah', senderRole: 'operator', sentAt: '2026-11-14T03:06:00.000Z' },
  unreadCount: 2,
  ...over,
});
