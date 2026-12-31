import type { ChatMessage, ChatStatusLine } from '@sernus/contracts';

import { addMessage, cardTitle, chatSubtitle, dayKind, firstName, messagesOf, previewSender, shortDate, statusLine, threadRows } from './chat';

const ZONE = 'Asia/Jakarta';
const ME = '0190a000-0000-7000-8000-0000000000c1';
const RUDI = '0190a000-0000-7000-8000-0000000000e1';
const THREAD = '0190a000-0000-7000-8000-0000000000aa';
const BOOKING = '0190a000-0000-7000-8000-0000000000b1';

let seq = 0;
const message = (over: Partial<ChatMessage> = {}): ChatMessage => ({
  id: `0190a000-0000-7000-8000-${String(++seq).padStart(12, '0')}`,
  conversationId: THREAD,
  kind: 'text',
  sentAt: '2026-11-12T07:02:00.000Z',
  sender: { userId: ME, name: 'Tara Anindya', role: 'customer' },
  body: 'Hi',
  photo: null,
  status: null,
  booking: null,
  ...over,
});

const line = (over: Partial<ChatStatusLine>): ChatStatusLine => ({ event: 'booking_status', bookingId: BOOKING, to: null, actorKind: null, name: null, ...over });

describe('dayKind', () => {
  const now = new Date('2026-11-14T03:00:00.000Z'); // 10:00 on Sat 14 Nov in Jakarta

  it('says today for an instant on the same local day', () => {
    expect(dayKind('2026-11-13T17:30:00.000Z', now, ZONE)).toBe('today'); // 00:30 on the 14th in Jakarta
  });

  it('says yesterday for the local day before', () => {
    expect(dayKind('2026-11-13T16:59:00.000Z', now, ZONE)).toBe('yesterday'); // 23:59 on the 13th
  });

  it('says earlier for anything older', () => {
    expect(dayKind('2026-11-12T03:00:00.000Z', now, ZONE)).toBe('earlier');
  });
});

describe('shortDate', () => {
  it('writes the day and month on the given clock ("4 Nov")', () => {
    expect(shortDate('2026-11-03T18:00:00.000Z', 'en', ZONE)).toBe('4 Nov');
  });
});

describe('firstName', () => {
  it('keeps the first word of a name', () => {
    expect(firstName('Rudi Alamsyah')).toBe('Rudi');
    expect(firstName('  Siti ')).toBe('Siti');
  });
});

describe('previewSender', () => {
  const last = { senderId: RUDI, senderName: 'Rudi Alamsyah', kind: 'text' as const };

  it('is you for your own last message', () => {
    expect(previewSender({ ...last, senderId: ME }, ME)).toEqual({ kind: 'you' });
  });

  it('is the first name of someone else', () => {
    expect(previewSender(last, ME)).toEqual({ kind: 'name', name: 'Rudi' });
  });

  it('is nobody for an automatic line or a writer with no name', () => {
    expect(previewSender({ ...last, senderId: null, senderName: null, kind: 'status' }, ME)).toBeNull();
    expect(previewSender({ ...last, senderName: null }, ME)).toBeNull();
  });
});

describe('threadRows', () => {
  it('puts a day row before the first message of each local day', () => {
    const a = message({ sentAt: '2026-11-12T07:02:00.000Z' });
    const b = message({ sentAt: '2026-11-12T07:10:00.000Z' });
    const c = message({ sentAt: '2026-11-13T17:30:00.000Z' }); // the 14th in Jakarta
    const rows = threadRows([a, b, c], ME, ZONE);
    expect(rows.map((r) => (r.type === 'day' ? r.date : r.message.id))).toEqual(['2026-11-12', a.id, b.id, '2026-11-14', c.id]);
  });

  it('marks your own messages and labels everyone else’s', () => {
    const mine = message();
    const theirs = message({ sender: { userId: RUDI, name: 'Rudi Alamsyah', role: 'operator' } });
    const auto = message({ kind: 'status', sender: null, body: null, status: line({ event: 'operator_joined', name: 'Rudi Alamsyah' }) });
    const rows = threadRows([mine, theirs, auto], ME, ZONE).filter((r) => r.type === 'message');
    expect(rows.map((r) => r.type === 'message' && [r.mine, r.labelled])).toEqual([
      [true, false],
      [false, true],
      [false, false],
    ]);
  });
});

describe('statusLine', () => {
  it('words the operator joining and leaving with their name', () => {
    expect(statusLine(line({ event: 'operator_joined', name: 'Rudi Alamsyah' }))).toEqual({ key: 'joined', name: 'Rudi Alamsyah' });
    expect(statusLine(line({ event: 'operator_left', name: 'Andi' }))).toEqual({ key: 'left', name: 'Andi' });
  });

  it('words each booking step', () => {
    expect(statusLine(line({ to: 'booked', actorKind: 'member' })).key).toBe('confirmed');
    expect(statusLine(line({ to: 'on_the_way', actorKind: 'member', name: 'Rudi Alamsyah' }))).toEqual({ key: 'onTheWay', name: 'Rudi' });
    expect(statusLine(line({ to: 'on_progress', actorKind: 'member' })).key).toBe('started');
    expect(statusLine(line({ to: 'finished', actorKind: 'member' })).key).toBe('finished');
    expect(statusLine(line({ to: 'completed', actorKind: 'member' })).key).toBe('completed');
    expect(statusLine(line({ to: 'pending', actorKind: 'customer' })).key).toBe('rescheduled');
  });

  it('says who cancelled', () => {
    expect(statusLine(line({ to: 'cancelled', actorKind: 'customer' })).key).toBe('cancelledByYou');
    expect(statusLine(line({ to: 'cancelled', actorKind: 'member' })).key).toBe('cancelledByProvider');
    expect(statusLine(line({ to: 'cancelled', actorKind: 'system' })).key).toBe('cancelled');
  });

  it('falls back to the doer when the person who started the trip has no name', () => {
    expect(statusLine(line({ to: 'on_the_way', actorKind: 'member', name: null }))).toEqual({ key: 'onTheWayNoName', name: null });
  });
});

describe('cardTitle', () => {
  it('names the card after where the booking is now', () => {
    expect(cardTitle('pending')).toBe('created');
    expect(cardTitle('on_progress')).toBe('created');
    expect(cardTitle('completed')).toBe('completed');
    expect(cardTitle('cancelled')).toBe('cancelled');
  });
});

describe('chatSubtitle', () => {
  it('names the operator in the chat now, else the category', () => {
    expect(chatSubtitle([{ userId: RUDI, name: 'Rudi Alamsyah' }])).toEqual({ kind: 'operator', name: 'Rudi Alamsyah' });
    expect(chatSubtitle([])).toEqual({ kind: 'category' });
    expect(chatSubtitle([{ userId: RUDI, name: null }])).toEqual({ kind: 'category' });
  });
});

describe('messagesOf and addMessage', () => {
  const page = (items: ChatMessage[], hasMore = false) => ({ items, hasMore });

  it('lists the loaded pages oldest first (the newest page is loaded first)', () => {
    const [a, b, c] = [message(), message(), message()];
    const data = { pages: [page([b, c]), page([a])], pageParams: [undefined, b.id] };
    expect(messagesOf(data).map((m) => m.id)).toEqual([a.id, b.id, c.id]);
  });

  it('adds a new message at the end of the newest page, once', () => {
    const [a, b] = [message(), message()];
    const data = { pages: [page([a])], pageParams: [undefined] };
    const once = addMessage(data, b);
    expect(messagesOf(once).map((m) => m.id)).toEqual([a.id, b.id]);
    expect(addMessage(once, b)).toBe(once);
  });

  it('leaves a thread that was never loaded alone', () => {
    expect(addMessage(undefined, message())).toBeUndefined();
  });
});
