import { beforeEach, describe, expect, it } from 'vitest';
import type { BookingStatus, ChatBookingCard, ChatMessage } from '@sernus/contracts';
import { FakeChatBookings, FakeChatPeople, FakeChatPhotos, FakeRealtime, InMemoryChat } from '../../../../test/fakes/chat.fakes.js';
import { FakeUnitOfWork } from '../../../../test/fakes/scheduling.fakes.js';
import { NotFoundError, RuleViolationError } from '../../../shared/domain/errors.js';
import type { ChatViewer } from '../domain/chat-access.js';
import { ChatDelivery } from './chat-delivery.js';
import { ChatTimeline } from './chat-timeline.js';
import { ChatViews } from './chat-views.js';
import { Chats } from './chats.js';

const ORG = '0190a000-0000-7000-8000-0000000000aa';
const OTHER_ORG = '0190a000-0000-7000-8000-0000000000ab';
const CUST = '0190a000-0000-7000-8000-000000000c01';
const CUST2 = '0190a000-0000-7000-8000-000000000c02';
const ADMIN = '0190a000-0000-7000-8000-000000000d01';
const OP = '0190a000-0000-7000-8000-000000000d02';
const OP2 = '0190a000-0000-7000-8000-000000000d03';
const OP_MEMBER = '0190a000-0000-7000-8000-000000000e02';
const OP2_MEMBER = '0190a000-0000-7000-8000-000000000e03';
const BOOKING = '0190a000-0000-7000-8000-0000000000b1';
const PHOTO = '0190a000-0000-7000-8000-0000000000f1';
const uuid = (prefix: string, n: number) => `${prefix}-0000-7000-8000-${String(n).padStart(12, '0')}`;

let clock: Date;
let repo: InMemoryChat;
let bookings: FakeChatBookings;
let people: FakeChatPeople;
let photos: FakeChatPhotos;
let realtime: FakeRealtime;
let chats: Chats;
let timeline: ChatTimeline;

const customer = (userId = CUST): ChatViewer => ({ userId, member: null });
const admin: ChatViewer = { userId: ADMIN, member: { orgId: ORG, role: 'admin' } };
const operator = (userId = OP, orgId = ORG): ChatViewer => ({ userId, member: { orgId, role: 'operator' } });
const tick = (s = 1) => (clock = new Date(clock.getTime() + s * 1000));
const text = (body: string, confirmContact = false) => ({ kind: 'text' as const, body, confirmContact });
const codeOf = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return e instanceof RuleViolationError ? e.code : (e as Error).constructor.name;
  }
  return 'no error';
};
const card = (status: BookingStatus): ChatBookingCard => ({
  id: BOOKING,
  referenceNo: 'SRN-2612-0001',
  serviceTitle: 'AC cleaning',
  status,
  startsAt: '2026-12-21T03:00:00.000Z',
  endsAt: '2026-12-21T04:00:00.000Z',
  allDay: false,
});
const setStatus = (status: BookingStatus) => bookings.cards.set(BOOKING, { card: card(status), customerId: CUST, orgId: ORG });
let changes = 0;
const moved = (from: BookingStatus | null, to: BookingStatus, actor: { kind: 'customer' | 'member' | 'system'; id: string | null } = { kind: 'member', id: ADMIN }) => {
  setStatus(to);
  tick();
  return timeline.bookingStatus({ changeId: uuid('0190c000', ++changes), bookingId: BOOKING, orgId: ORG, customerId: CUST, from, to, actorKind: actor.kind, actorId: actor.id }, clock);
};
let assignments = 0;
const assigned = (memberId: string) => {
  tick();
  return timeline.operatorAssigned({ orgId: ORG, bookingId: BOOKING, assignmentId: uuid('0190d000', ++assignments), memberId }, clock);
};
const threadId = () => [...repo.threadRows.values()].find((t) => t.customerId === CUST && t.orgId === ORG)!.id;
const send = async (viewer: ChatViewer, body: string) => {
  tick();
  return chats.send(viewer, threadId(), text(body));
};
const bodies = (items: ChatMessage[]) => items.map((m) => m.body ?? m.status?.event ?? m.kind);

beforeEach(() => {
  clock = new Date('2026-12-20T01:00:00Z');
  changes = 0;
  assignments = 0;
  repo = new InMemoryChat();
  bookings = new FakeChatBookings();
  people = new FakeChatPeople();
  photos = new FakeChatPhotos();
  realtime = new FakeRealtime();
  people.live.add(ORG);
  people.providers.set(ORG, 'Dingin AC');
  for (const [id, name] of [
    [CUST, 'Ani'],
    [ADMIN, 'Siti'],
    [OP, 'Rudi'],
    [OP2, 'Budi'],
  ] as const)
    people.names.set(id, name);
  people.members.set(`${ORG}:${OP_MEMBER}`, OP);
  people.members.set(`${ORG}:${OP2_MEMBER}`, OP2);
  const clockPort = { now: () => clock };
  const views = new ChatViews(bookings, people, photos);
  const delivery = new ChatDelivery(repo, realtime, people);
  chats = new Chats(repo, bookings, people, photos, views, delivery, new FakeUnitOfWork(), clockPort);
  timeline = new ChatTimeline(repo, bookings, people, views, delivery, new FakeUnitOfWork());
});

describe('Ask a question (CH-01)', () => {
  it('opens the one thread with a live business; asking again opens the same one', async () => {
    const first = await chats.open(customer(), ORG);
    expect(first).toMatchObject({ orgId: ORG, provider: { name: 'Dingin AC' }, customer: { userId: CUST, name: 'Ani' }, canSend: true, readUntil: null, openBooking: null });
    expect((await chats.open(customer(), ORG)).id).toBe(first.id);
    expect(repo.threadRows.size).toBe(1);
  });

  it('a business that is not live is not found', async () => {
    expect(await codeOf(chats.open(customer(), OTHER_ORG))).toBe(NotFoundError.name);
  });

  it('the open booking shows in the strip', async () => {
    setStatus('booked');
    expect((await chats.open(customer(), ORG)).openBooking).toEqual(card('booked'));
  });
});

describe('sending', () => {
  beforeEach(async () => {
    await chats.open(customer(), ORG);
  });

  it('a text is saved, named "Ani · customer", announced (MessageSent) and sent to the customer and the Owner and Admins', async () => {
    const sent = await send(customer(), 'Bisa besok?');
    expect(sent).toMatchObject({ kind: 'text', body: 'Bisa besok?', sender: { userId: CUST, name: 'Ani', role: 'customer' }, photo: null, status: null, booking: null });
    expect(repo.events.map((e) => e.type)).toEqual(['MessageSent']);
    expect(realtime.sent).toEqual([{ rooms: [`user:${CUST}`, `org:${ORG}`], event: 'message.sent', payload: sent }]);
    const reply = await send(admin, 'Bisa, jam 9');
    expect(reply.sender).toEqual({ userId: ADMIN, name: 'Siti', role: 'admin' });
  });

  it('a phone number or WhatsApp link needs the sender to confirm; nothing is saved until then', async () => {
    expect(await codeOf(send(customer(), 'WA saya 0812 3456 7890'))).toBe('CONTACT_DETAILS');
    expect(repo.messageRows).toHaveLength(0);
    expect((await chats.send(customer(), threadId(), text('WA saya 0812 3456 7890', true))).body).toBe('WA saya 0812 3456 7890');
  });

  it('a photo is attached to its message for the sender, and shown with its link', async () => {
    const sent = await chats.send(customer(), threadId(), { kind: 'photo', mediaId: PHOTO, body: 'AC bocor', confirmContact: false });
    expect(photos.attached).toEqual([{ mediaId: PHOTO, by: CUST, messageId: sent.id }]);
    expect(sent).toMatchObject({ kind: 'photo', body: 'AC bocor', photo: { id: PHOTO, status: 'ready', url: `https://files.test/${PHOTO}` } });
  });

  it("a photo that can't be attached saves nothing", async () => {
    photos.refuse.set(PHOTO, new NotFoundError('No such file'));
    expect(await codeOf(chats.send(customer(), threadId(), { kind: 'photo', mediaId: PHOTO, body: null, confirmContact: false }))).toBe(NotFoundError.name);
    expect(repo.messageRows).toHaveLength(0);
  });

  it("someone else's thread, another business's staff and an operator never on a job: not found", async () => {
    for (const viewer of [customer(CUST2), { userId: ADMIN, member: { orgId: OTHER_ORG, role: 'admin' as const } }, operator()]) {
      expect(await codeOf(chats.send(viewer, threadId(), text('Hi')))).toBe(NotFoundError.name);
      expect(await codeOf(chats.thread(viewer, threadId()))).toBe(NotFoundError.name);
      expect(await codeOf(chats.messages(viewer, threadId(), { limit: 50 }))).toBe(NotFoundError.name);
    }
    expect(await codeOf(chats.thread(customer(), '0190a000-0000-7000-8000-000000000999'))).toBe(NotFoundError.name);
  });
});

describe('the operator (CH-02, CH-03)', () => {
  it('joins when given the job, reads earlier messages and writes; gets messages live', async () => {
    await moved(null, 'pending', { kind: 'customer', id: CUST });
    await send(customer(), 'Sebelum operator');
    await assigned(OP_MEMBER);
    await moved('pending', 'booked');
    expect(bodies((await chats.messages(operator(), threadId(), { limit: 50 })).items)).toEqual(['booking_card', 'Sebelum operator', 'operator_joined', 'booking_status']);
    realtime.sent = [];
    await send(operator(), 'Saya Rudi, besok datang');
    expect(realtime.sent[0]!.rooms).toEqual([`user:${CUST}`, `org:${ORG}`, `user:${OP}`]);
    expect((await chats.thread(operator(), threadId())).canSend).toBe(true);
  });

  it('leaves when the job moves: reads up to then, cannot write, and the new operator joins', async () => {
    await moved(null, 'pending', { kind: 'customer', id: CUST });
    await assigned(OP_MEMBER);
    await send(customer(), 'Sebelum ganti');
    realtime.sent = [];
    await assigned(OP2_MEMBER);
    const left = realtime.sent.find((s) => (s.payload as ChatMessage).status?.event === 'operator_left')!;
    expect(left.rooms).toContain(`user:${OP}`);
    expect((left.payload as ChatMessage).status).toEqual({ event: 'operator_left', bookingId: BOOKING, to: null, actorKind: null, name: 'Rudi' });
    realtime.sent = [];
    await send(customer(), 'Setelah ganti');
    expect(realtime.sent[0]!.rooms).toEqual([`user:${CUST}`, `org:${ORG}`, `user:${OP2}`]);
    const thread = await chats.thread(operator(), threadId());
    expect(thread.canSend).toBe(false);
    expect(thread.readUntil).not.toBeNull();
    expect(bodies((await chats.messages(operator(), threadId(), { limit: 50 })).items)).toEqual(['booking_card', 'operator_joined', 'Sebelum ganti', 'operator_left']);
    expect(await codeOf(send(operator(), 'Masih bisa?'))).toBe('CHAT_READ_ONLY');
    expect((await chats.thread(operator(OP2), threadId())).canSend).toBe(true);
  });

  it('after leaving, the booking as it is now is hidden: no open booking strip, cards without the live booking', async () => {
    await moved(null, 'pending', { kind: 'customer', id: CUST });
    await assigned(OP_MEMBER);
    await assigned(OP2_MEMBER);
    setStatus('booked');
    expect((await chats.thread(operator(), threadId())).openBooking).toBeNull();
    const [cardMessage] = (await chats.messages(operator(), threadId(), { limit: 50 })).items;
    expect(cardMessage).toMatchObject({ kind: 'booking_card', booking: null });
    expect((await chats.thread(operator(OP2), threadId())).openBooking).toEqual(card('booked'));
    expect((await chats.messages(operator(OP2), threadId(), { limit: 50 })).items[0]!.booking).toEqual(card('booked'));
  });

  it('an operator no longer in the team gets nothing live, even before their leaving line is written', async () => {
    await moved(null, 'pending', { kind: 'customer', id: CUST });
    await assigned(OP_MEMBER);
    people.members.delete(`${ORG}:${OP_MEMBER}`);
    realtime.sent = [];
    await send(customer(), 'Rudi was removed');
    expect(realtime.sent[0]!.rooms).toEqual([`user:${CUST}`, `org:${ORG}`]);
  });

  it('leaves when the booking is completed or cancelled', async () => {
    await moved(null, 'pending', { kind: 'customer', id: CUST });
    await assigned(OP_MEMBER);
    await moved('pending', 'booked');
    await moved('booked', 'cancelled', { kind: 'customer', id: CUST });
    expect(bodies((await chats.messages(admin, threadId(), { limit: 50 })).items)).toEqual(['booking_card', 'operator_joined', 'booking_status', 'booking_status', 'operator_left']);
    expect((await chats.thread(operator(), threadId())).canSend).toBe(false);
  });

  it('a job given after the booking ended adds no one', async () => {
    await moved(null, 'pending', { kind: 'customer', id: CUST });
    await moved('pending', 'cancelled', { kind: 'customer', id: CUST });
    await assigned(OP_MEMBER);
    expect(repo.periodRows).toHaveLength(0);
  });
});

describe('automatic lines', () => {
  it('a card when the booking is made, then a line per status change naming who moved it', async () => {
    await moved(null, 'pending', { kind: 'customer', id: CUST });
    await assigned(OP_MEMBER);
    await moved('booked', 'on_the_way', { kind: 'member', id: OP });
    const items = (await chats.messages(customer(), threadId(), { limit: 50 })).items;
    expect(items[0]).toMatchObject({ kind: 'booking_card', sender: null, booking: card('on_the_way') });
    expect(items.at(-1)!.status).toEqual({ event: 'booking_status', bookingId: BOOKING, to: 'on_the_way', actorKind: 'member', name: 'Rudi' });
    expect(realtime.sent.at(-1)!.rooms).toEqual([`user:${CUST}`, `org:${ORG}`, `user:${OP}`]);
  });

  it('a retried event adds nothing twice', async () => {
    const event = { changeId: uuid('0190c000', 1), bookingId: BOOKING, orgId: ORG, customerId: CUST, from: null, to: 'pending' as const, actorKind: 'customer' as const, actorId: CUST };
    setStatus('pending');
    await timeline.bookingStatus(event, clock);
    await timeline.bookingStatus(event, clock);
    const join = { orgId: ORG, bookingId: BOOKING, assignmentId: uuid('0190d000', 1), memberId: OP_MEMBER };
    await timeline.operatorAssigned(join, clock);
    await timeline.operatorAssigned(join, clock);
    expect(repo.messageRows.map((m) => m.kind)).toEqual(['booking_card', 'status']);
    expect(repo.periodRows).toHaveLength(1);
    expect(realtime.sent).toHaveLength(2);
  });
});

describe('reading', () => {
  beforeEach(async () => {
    await chats.open(customer(), ORG);
    for (let i = 1; i <= 5; i++) await send(customer(), `m${i}`);
  });

  it('the newest page first, then older ones, then newer ones to catch up', async () => {
    const newest = await chats.messages(customer(), threadId(), { limit: 2 });
    expect(bodies(newest.items)).toEqual(['m4', 'm5']);
    expect(newest.hasMore).toBe(true);
    const older = await chats.messages(customer(), threadId(), { before: newest.items[0]!.id, limit: 2 });
    expect(bodies(older.items)).toEqual(['m2', 'm3']);
    const oldest = await chats.messages(customer(), threadId(), { before: older.items[0]!.id, limit: 2 });
    expect(bodies(oldest.items)).toEqual(['m1']);
    expect(oldest.hasMore).toBe(false);
    const after = await chats.messages(customer(), threadId(), { after: oldest.items[0]!.id, limit: 3 });
    expect(bodies(after.items)).toEqual(['m2', 'm3', 'm4']);
    expect(after.hasMore).toBe(true);
    expect((await chats.messages(customer(), threadId(), { after: newest.items[1]!.id, limit: 3 })).hasMore).toBe(false);
  });
});

describe('the chat lists (CH-05)', () => {
  it('customers see their threads with a message, latest first; Owner and Admins see the business’s', async () => {
    const empty = await chats.open(customer(CUST2), ORG);
    await chats.open(customer(), ORG);
    await send(customer(), 'first');
    people.live.add(OTHER_ORG);
    const other = await chats.open(customer(), OTHER_ORG);
    tick();
    await chats.send(customer(), other.id, text('other business'));
    const mine = await chats.list(customer(), { limit: 20 });
    expect(mine.items.map((t) => t.orgId)).toEqual([OTHER_ORG, ORG]);
    expect(mine.items[1]!.lastMessage).toMatchObject({ body: 'first', senderRole: 'customer', kind: 'text' });
    const business = await chats.list(admin, { limit: 20 });
    expect(business.items.map((t) => t.id)).toEqual([threadId()]);
    expect(business.items.map((t) => t.id)).not.toContain(empty.id);
  });

  it('pages with a cursor', async () => {
    const people_ = [CUST, CUST2, '0190a000-0000-7000-8000-000000000c03'];
    for (const who of people_) {
      const t = await chats.open(customer(who), ORG);
      tick();
      await chats.send(customer(who), t.id, text(`from ${who}`));
    }
    const first = await chats.list(admin, { limit: 2 });
    expect(first.items.map((t) => t.customer.userId)).toEqual([people_[2], people_[1]]);
    const rest = await chats.list(admin, { cursor: first.nextCursor!, limit: 2 });
    expect(rest.items.map((t) => t.customer.userId)).toEqual([people_[0]]);
    expect(rest.nextCursor).toBeNull();
    expect(await codeOf(chats.list(admin, { cursor: 'bad', limit: 2 }))).toBe('INVALID_CURSOR');
  });

  it('an operator sees only customers whose job is or was theirs, the preview up to when they left', async () => {
    await moved(null, 'pending', { kind: 'customer', id: CUST });
    await assigned(OP_MEMBER);
    const elsewhere = await chats.open(customer(CUST2), ORG);
    tick();
    await chats.send(customer(CUST2), elsewhere.id, text('not for Rudi'));
    expect((await chats.list(operator(), { limit: 20 })).items.map((t) => t.id)).toEqual([threadId()]);
    await assigned(OP2_MEMBER);
    await send(customer(), 'after Rudi left');
    const [row] = (await chats.list(operator(), { limit: 20 })).items;
    expect(row!.lastMessage.kind).toBe('status');
    expect((await chats.list(operator(OP2), { limit: 20 })).items[0]!.lastMessage.body).toBe('after Rudi left');
  });

  it("an operator's list pages with a cursor too", async () => {
    const threads: string[] = [];
    for (const [n, who] of [CUST, CUST2, '0190a000-0000-7000-8000-000000000c03'].entries()) {
      const bookingId = uuid('0190e000', n + 1);
      bookings.cards.set(bookingId, { card: { ...card('booked'), id: bookingId }, customerId: who, orgId: ORG });
      tick();
      await timeline.operatorAssigned({ orgId: ORG, bookingId, assignmentId: uuid('0190d000', 100 + n), memberId: OP_MEMBER }, clock);
      threads.push([...repo.threadRows.values()].find((t) => t.customerId === who)!.id);
    }
    const first = await chats.list(operator(), { limit: 2 });
    expect(first.items.map((t) => t.id)).toEqual([threads[2], threads[1]]);
    const rest = await chats.list(operator(), { cursor: first.nextCursor!, limit: 2 });
    expect(rest.items.map((t) => t.id)).toEqual([threads[0]]);
    expect(rest.nextCursor).toBeNull();
  });
});

describe('unread counts and names (15.6)', () => {
  const OWNER = '0190a000-0000-7000-8000-000000000d09';
  const owner: ChatViewer = { userId: OWNER, member: { orgId: ORG, role: 'owner' } };
  const unread = async (viewer: ChatViewer) => (await chats.list(viewer, { limit: 20 })).items.map((t) => t.unreadCount);
  const lastId = () => repo.messageRows.at(-1)!.id;

  beforeEach(async () => {
    await chats.open(customer(), ORG);
  });

  it('each reader counts messages from others after their own last read; marking read is theirs alone', async () => {
    await send(admin, 'Halo');
    await send(admin, 'Bisa jam 9?');
    expect(await unread(customer())).toEqual([2]);
    expect(await unread(admin)).toEqual([0]);
    expect(await unread(owner)).toEqual([2]);

    await chats.markRead(customer(), threadId(), lastId());
    expect(await unread(customer())).toEqual([0]);
    expect(await unread(owner)).toEqual([2]);

    await send(customer(), 'Bisa');
    expect(await unread(admin)).toEqual([1]);
    expect(await unread(customer())).toEqual([0]);
  });

  it('automatic cards and lines are not counted', async () => {
    await moved(null, 'pending', { kind: 'customer', id: CUST });
    await moved('pending', 'booked');
    expect(await unread(customer())).toEqual([0]);
  });

  it('marking read only moves forward, and only to a message of that thread the reader may read', async () => {
    await send(admin, 'one');
    const first = lastId();
    await send(admin, 'two');
    await chats.markRead(customer(), threadId(), lastId());
    await chats.markRead(customer(), threadId(), first);
    expect(await unread(customer())).toEqual([0]);

    people.live.add(OTHER_ORG);
    const other = await chats.open(customer(CUST2), OTHER_ORG);
    tick();
    const elsewhere = await chats.send(customer(CUST2), other.id, text('elsewhere'));
    expect(await codeOf(chats.markRead(customer(), threadId(), elsewhere.id))).toBe(NotFoundError.name);
    expect(await codeOf(chats.markRead(customer(), other.id, elsewhere.id))).toBe(NotFoundError.name);
  });

  it('an operator counts only what they may read: nothing after they left', async () => {
    await moved(null, 'pending', { kind: 'customer', id: CUST });
    await assigned(OP_MEMBER);
    await send(customer(), 'for Rudi');
    expect(await unread(operator())).toEqual([1]);
    await assigned(OP2_MEMBER);
    await send(customer(), 'after Rudi left');
    expect(await unread(operator())).toEqual([1]);
    expect(await chats.unread(operator())).toEqual({ threads: 1 });
    await chats.markRead(operator(), threadId(), repo.messageRows.find((m) => m.body === 'for Rudi')!.id);
    expect(await chats.unread(operator())).toEqual({ threads: 0 });
    expect(await codeOf(chats.markRead(operator(), threadId(), lastId()))).toBe(NotFoundError.name);
  });

  it('the tab counts threads with anything unread', async () => {
    people.live.add(OTHER_ORG);
    const other = await chats.open(customer(), OTHER_ORG);
    expect(await chats.unread(customer())).toEqual({ threads: 0 });
    await send(admin, 'Halo');
    tick();
    await chats.send({ userId: '0190a000-0000-7000-8000-000000000d77', member: { orgId: OTHER_ORG, role: 'admin' } }, other.id, text('Hi'));
    tick();
    await chats.send({ userId: '0190a000-0000-7000-8000-000000000d77', member: { orgId: OTHER_ORG, role: 'admin' } }, other.id, text('Again'));
    expect(await chats.unread(customer())).toEqual({ threads: 2 });
    expect(await chats.unread(admin)).toEqual({ threads: 0 });
    expect(await chats.unread(owner)).toEqual({ threads: 1 });
  });

  it('a list row names who wrote the last message', async () => {
    await send(admin, 'Halo');
    const [row] = (await chats.list(customer(), { limit: 20 })).items;
    expect(row!.lastMessage).toMatchObject({ senderId: ADMIN, senderName: 'Siti', senderRole: 'admin' });
  });

  it('the thread names the operators in it now; none once they leave, and none for a reader who left', async () => {
    expect((await chats.thread(customer(), threadId())).operators).toEqual([]);
    await moved(null, 'pending', { kind: 'customer', id: CUST });
    await assigned(OP_MEMBER);
    expect((await chats.thread(customer(), threadId())).operators).toEqual([{ userId: OP, name: 'Rudi' }]);
    await assigned(OP2_MEMBER);
    expect((await chats.thread(customer(), threadId())).operators).toEqual([{ userId: OP2, name: 'Budi' }]);
    expect((await chats.thread(operator(), threadId())).operators).toEqual([]);
  });
});

describe('who may open a chat photo', () => {
  it('whoever may read the message; an operator only up to when they left', async () => {
    await moved(null, 'pending', { kind: 'customer', id: CUST });
    await assigned(OP_MEMBER);
    tick();
    const before = await chats.send(customer(), threadId(), { kind: 'photo', mediaId: PHOTO, body: null, confirmContact: false });
    await assigned(OP2_MEMBER);
    tick();
    const after = await chats.send(customer(), threadId(), { kind: 'photo', mediaId: '0190a000-0000-7000-8000-0000000000f2', body: null, confirmContact: false });
    expect(await chats.canSeeMessage(operator(), before.id)).toBe(true);
    expect(await chats.canSeeMessage(operator(), after.id)).toBe(false);
    expect(await chats.canSeeMessage(admin, after.id)).toBe(true);
    expect(await chats.canSeeMessage(customer(CUST2), before.id)).toBe(false);
    expect(await chats.canSeeMessage(customer(), '0190a000-0000-7000-8000-000000000999')).toBe(false);
  });

  it('a photo sent the same moment the operator left is past their leaving line', async () => {
    await moved(null, 'pending', { kind: 'customer', id: CUST });
    await assigned(OP_MEMBER);
    await assigned(OP2_MEMBER);
    // No tick: sent at the very time Rudi left, but after his leaving line.
    const same = await chats.send(customer(), threadId(), { kind: 'photo', mediaId: PHOTO, body: null, confirmContact: false });
    expect(await chats.canSeeMessage(operator(), same.id)).toBe(false);
  });
});

describe('a banned customer (13.3)', () => {
  it('can’t start or write in a chat; their thread reads as closed for sending; the business can still write', async () => {
    const opened = await chats.open(customer(), ORG);
    people.banned.add(CUST);
    await expect(chats.open(customer(), ORG)).rejects.toMatchObject({ code: 'CUSTOMER_BANNED' });
    await expect(send(customer(), 'Halo?')).rejects.toMatchObject({ code: 'CUSTOMER_BANNED' });
    expect((await chats.thread(customer(), opened.id)).canSend).toBe(false);
    expect(repo.events).toEqual([]);
    expect((await send(admin, 'Teknisi kami tetap datang besok')).body).toBe('Teknisi kami tetap datang besok');
  });
});
