import { Inject, Injectable } from '@nestjs/common';
import { Id, type ChatMessage, type ChatMessagePage, type ChatMessagesQuery, type ChatThread, type ChatThreadPage, type ChatThreadsQuery, type ChatUnread, type SendMessageRequest } from '@sernus/contracts';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { UNIT_OF_WORK, type UnitOfWork } from '../../../shared/application/unit-of-work.js';
import { ForbiddenError, NotFoundError, RuleViolationError } from '../../../shared/domain/errors.js';
import { newId } from '../../../shared/domain/id.js';
import { chatAccess, type ChatAccess, type ChatViewer } from '../domain/chat-access.js';
import { writeMessage, type MessageRecord } from '../domain/message.js';
import { ChatDelivery } from './chat-delivery.js';
import { ChatViews } from './chat-views.js';
import {
  CHAT_BOOKINGS,
  CHAT_PEOPLE,
  CHAT_PHOTOS,
  CHAT_REPOSITORY,
  type ChatBookings,
  type ChatPeople,
  type ChatPhotos,
  type ChatRepository,
  type ThreadRow,
} from './ports/chat.ports.js';

const notFound = () => new NotFoundError('No such chat');
/** The customer, Owner and Admins read everything. */
const FULL = { readUpTo: null, readUntil: null };
const badCursor = () => new RuleViolationError('INVALID_CURSOR', 'This page link is not valid; load the chats again');

const encodeCursor = (at: Date, id: string) => Buffer.from(`${at.toISOString()}|${id}`).toString('base64url');
const decodeCursor = (cursor: string) => {
  const [iso, id, ...rest] = Buffer.from(cursor, 'base64url').toString('utf8').split('|');
  const at = new Date(iso ?? '');
  if (rest.length > 0 || Number.isNaN(at.getTime()) || at.toISOString() !== iso || !Id.safeParse(id).success) throw badCursor();
  return { at, id: id! };
};
const isBefore = (a: { at: Date; id: string }, b: { at: Date; id: string }) => a.at < b.at || (a.at.getTime() === b.at.getTime() && a.id < b.id);

/**
 * Chat for its readers (roadmap 7.2): Ask a question, the chat lists, a thread, its messages and
 * sending. Who may do what is chatAccess's (domain); anyone without access gets "not found".
 */
@Injectable()
export class Chats {
  constructor(
    @Inject(CHAT_REPOSITORY) private readonly chats: ChatRepository,
    @Inject(CHAT_BOOKINGS) private readonly bookings: ChatBookings,
    @Inject(CHAT_PEOPLE) private readonly people: ChatPeople,
    @Inject(CHAT_PHOTOS) private readonly photos: ChatPhotos,
    private readonly views: ChatViews,
    private readonly delivery: ChatDelivery,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** Ask a question: the customer's thread with a live business, made the first time. */
  async open(viewer: ChatViewer, orgId: string): Promise<ChatThread> {
    if (!(await this.people.isLive(orgId))) throw new NotFoundError('No such provider');
    await this.assertNotBanned(viewer);
    const thread = await this.chats.ensureThread(viewer.userId, orgId, this.clock.now());
    return this.threadView(thread, { role: 'customer', canSend: true, readUntil: null, readUpTo: null });
  }

  async thread(viewer: ChatViewer, threadId: string): Promise<ChatThread> {
    const { thread, access } = await this.access(viewer, threadId);
    const banned = access.role === 'customer' && (await this.people.isBanned(viewer.userId));
    return this.threadView(thread, banned ? { ...access, canSend: false } : access);
  }

  /** A banned customer (13.3) reads but doesn't write; staff are never banned. */
  private async assertNotBanned(viewer: ChatViewer): Promise<void> {
    if (viewer.member === null && (await this.people.isBanned(viewer.userId))) {
      throw new ForbiddenError('This account can’t send messages', 'CUSTOMER_BANNED');
    }
  }

  async messages(viewer: ChatViewer, threadId: string, q: ChatMessagesQuery): Promise<ChatMessagePage> {
    const { access } = await this.access(viewer, threadId);
    const found = await this.chats.messages({ conversationId: threadId, before: q.before, after: q.after, until: access.readUntil, upTo: access.readUpTo, limit: q.limit });
    const more = found.length > q.limit;
    // `after` reads forward (the extra one is the newest); otherwise backward (the extra one is the oldest).
    const page = more ? (q.after ? found.slice(0, q.limit) : found.slice(1)) : found;
    return { items: await this.views.messages(page, { liveBookings: access.readUpTo === null && access.readUntil === null }), hasMore: more };
  }

  async send(viewer: ChatViewer, threadId: string, request: SendMessageRequest): Promise<ChatMessage> {
    const thread = await this.chats.thread(threadId);
    const access = thread ? chatAccess(viewer, thread, await this.chats.periods(thread.id)) : null;
    if (!thread || !access) throw notFound();
    await this.assertNotBanned(viewer);
    const { message, event } = writeMessage({ id: newId(), thread, senderId: viewer.userId, access, request, now: this.clock.now() });
    await this.uow.run(async () => {
      if (request.kind === 'photo') await this.photos.attach(request.mediaId, viewer.userId, message.id);
      await this.chats.add(message, [event]);
    });
    const [view] = await this.views.messages([message]);
    await this.delivery.deliver(thread, view!);
    return view!;
  }

  /** The viewer's chat list, latest activity first, each with their own unread count; an operator's rows end where they left. */
  async list(viewer: ChatViewer, q: ChatThreadsQuery): Promise<ChatThreadPage> {
    const after = q.cursor === undefined ? undefined : decodeCursor(q.cursor);
    const rows = viewer.member?.role === 'operator' ? await this.operatorRows(viewer, after, q.limit + 1) : await this.rows(viewer, after, q.limit + 1);
    const page = rows.slice(0, q.limit);
    const last = page.at(-1);
    const unread = await this.unreadIn(viewer, page);
    return {
      items: await this.views.summaries(page.map((r) => ({ ...r, unreadCount: unread.get(r.thread.id) ?? 0 }))),
      nextCursor: rows.length > q.limit && last ? encodeCursor(last.last.sentAt, last.thread.id) : null,
    };
  }

  /** Marks the thread read for this reader up to a message they may read in it (15.6); only ever forward. */
  async markRead(viewer: ChatViewer, threadId: string, messageId: string): Promise<void> {
    const { access } = await this.access(viewer, threadId);
    const message = await this.chats.message(messageId);
    const readable = message !== null && message.conversationId === threadId && (access.readUpTo === null || message.id <= access.readUpTo) && (access.readUntil === null || message.sentAt <= access.readUntil);
    if (!readable) throw new NotFoundError('No such message');
    await this.chats.markRead(threadId, viewer.userId, messageId, this.clock.now());
  }

  /** How many of the viewer's threads have something unread (the Chat tab's dot). */
  async unread(viewer: ChatViewer): Promise<ChatUnread> {
    if (viewer.member?.role !== 'operator') {
      const scope = viewer.member ? { orgId: viewer.member.orgId } : { customerId: viewer.userId };
      return { threads: await this.chats.unreadThreads(scope, viewer.userId) };
    }
    const threads = await this.chats.operatorThreads(viewer.member.orgId, viewer.userId);
    const readable = await Promise.all(threads.map(async (thread) => ({ thread, access: chatAccess(viewer, thread, await this.chats.periods(thread.id)) })));
    const counts = await this.counts(viewer, readable.filter((r): r is { thread: ThreadRow; access: ChatAccess } => r.access !== null));
    return { threads: [...counts.values()].filter((n) => n > 0).length };
  }

  /** Each row's unread count for this viewer, within what they may read. */
  private async unreadIn(viewer: ChatViewer, rows: readonly { thread: ThreadRow }[]): Promise<Map<string, number>> {
    const withAccess = await Promise.all(
      rows.map(async ({ thread }) => ({ thread, access: viewer.member?.role === 'operator' ? chatAccess(viewer, thread, await this.chats.periods(thread.id)) : FULL })),
    );
    return this.counts(viewer, withAccess.filter((r): r is { thread: ThreadRow; access: ChatAccess } => r.access !== null));
  }

  private async counts(viewer: ChatViewer, rows: readonly { thread: ThreadRow; access: Pick<ChatAccess, 'readUpTo' | 'readUntil'> }[]): Promise<Map<string, number>> {
    const marks = await this.chats.readMarks(viewer.userId, rows.map((r) => r.thread.id));
    return this.chats.unreadCounts(
      rows.map(({ thread, access }) => ({ conversationId: thread.id, userId: viewer.userId, after: marks.get(thread.id) ?? null, upTo: access.readUpTo, until: access.readUntil })),
    );
  }

  /** Media's rule for chat photos: whoever may read the message. */
  async canSeeMessage(viewer: ChatViewer, messageId: string): Promise<boolean> {
    const message = await this.chats.message(messageId);
    const thread = message ? await this.chats.thread(message.conversationId) : null;
    if (!message || !thread) return false;
    const access = chatAccess(viewer, thread, await this.chats.periods(thread.id));
    if (!access) return false;
    return (access.readUpTo === null || message.id <= access.readUpTo) && (access.readUntil === null || message.sentAt <= access.readUntil);
  }

  private async access(viewer: ChatViewer, threadId: string): Promise<{ thread: ThreadRow; access: ChatAccess }> {
    const thread = await this.chats.thread(threadId);
    const access = thread ? chatAccess(viewer, thread, await this.chats.periods(thread.id)) : null;
    if (!thread || !access) throw notFound();
    return { thread, access };
  }

  private async threadView(thread: ThreadRow, access: ChatAccess): Promise<ChatThread> {
    const current = access.readUpTo === null && access.readUntil === null;
    // The operators in the thread now ("Rudi Alamsyah (technician) is in this chat"); a reader who left sees none.
    const inThread = current ? [...new Set((await this.chats.periods(thread.id)).filter((p) => p.leftAt === null).map((p) => p.userId))] : [];
    const [customers, providers, openBooking] = await Promise.all([
      this.people.namesOf([thread.customerId, ...inThread]),
      this.people.providerNamesOf([thread.orgId]),
      // A reader who left sees nothing of the customer's bookings as they are now.
      access.readUpTo === null && access.readUntil === null ? this.bookings.openWith(thread.customerId, thread.orgId) : null,
    ]);
    return {
      id: thread.id,
      orgId: thread.orgId,
      provider: { name: providers.get(thread.orgId) ?? null },
      customer: { userId: thread.customerId, name: customers.get(thread.customerId) ?? null },
      canSend: access.canSend,
      readUntil: access.readUntil?.toISOString() ?? null,
      openBooking,
      operators: inThread.map((userId) => ({ userId, name: customers.get(userId) ?? null })),
    };
  }

  /** The customer's threads, or the business's for the Owner and Admins. */
  private async rows(viewer: ChatViewer, after: { at: Date; id: string } | undefined, limit: number) {
    const scope = viewer.member ? { orgId: viewer.member.orgId } : { customerId: viewer.userId };
    const threads = await this.chats.threads({ ...scope, after, limit });
    const last = await this.chats.lastMessages(threads.map((t) => ({ conversationId: t.id, until: null, upTo: null })));
    return threads.flatMap((thread) => (last.has(thread.id) ? [{ thread, last: last.get(thread.id)! }] : []));
  }

  /** Threads of customers whose job is or was the operator's; each ordered by the last message they may read. */
  private async operatorRows(viewer: ChatViewer, after: { at: Date; id: string } | undefined, limit: number) {
    const threads = await this.chats.operatorThreads(viewer.member!.orgId, viewer.userId);
    const readable = await Promise.all(threads.map(async (thread) => ({ thread, access: chatAccess(viewer, thread, await this.chats.periods(thread.id)) })));
    const visible = readable.filter((r): r is { thread: ThreadRow; access: ChatAccess } => r.access !== null);
    const last = await this.chats.lastMessages(visible.map((r) => ({ conversationId: r.thread.id, until: r.access.readUntil, upTo: r.access.readUpTo })));
    return visible
      .flatMap(({ thread }) => (last.has(thread.id) ? [{ thread, last: last.get(thread.id)! as MessageRecord }] : []))
      .map((r) => ({ ...r, key: { at: r.last.sentAt, id: r.thread.id } }))
      .filter((r) => !after || isBefore(r.key, after))
      .sort((a, b) => (isBefore(a.key, b.key) ? 1 : -1))
      .slice(0, limit);
  }
}
