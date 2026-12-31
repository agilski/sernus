import type { ChatBookingCard, ChatPhoto } from '@sernus/contracts';
import type { ChatBookings, ChatPeople, ChatPhotos, ChatRepository, MessageQuery, PeriodRow, ThreadListQuery, ThreadRow, UnreadQuery } from '../../src/modules/messaging/application/ports/chat.ports.js';
import type { MessageRecord } from '../../src/modules/messaging/domain/message.js';
import type { Realtime } from '../../src/shared/application/realtime.port.js';
import type { DomainEvent } from '../../src/shared/domain/domain-event.js';
import { newId } from '../../src/shared/domain/id.js';

const byActivity = (a: ThreadRow, b: ThreadRow) => b.lastMessageAt!.getTime() - a.lastMessageAt!.getTime() || (a.id < b.id ? 1 : -1);

export class InMemoryChat implements ChatRepository {
  threadRows = new Map<string, ThreadRow>();
  periodRows: PeriodRow[] = [];
  messageRows: MessageRecord[] = [];
  events: DomainEvent[] = [];

  async thread(id: string) {
    return this.threadRows.get(id) ?? null;
  }

  async ensureThread(customerId: string, orgId: string, _now: Date) {
    const found = [...this.threadRows.values()].find((t) => t.customerId === customerId && t.orgId === orgId);
    if (found) return found;
    const row = { id: newId(), customerId, orgId, lastMessageAt: null };
    this.threadRows.set(row.id, row);
    return row;
  }

  async periods(conversationId: string) {
    return this.periodRows.filter((p) => p.conversationId === conversationId).map((p) => ({ ...p }));
  }

  async openPeriodsOf(bookingId: string) {
    return this.periodRows.filter((p) => p.bookingId === bookingId && p.leftAt === null).map((p) => ({ ...p }));
  }

  async join(period: Omit<PeriodRow, 'leftAt' | 'lastMessageId'>) {
    if (this.periodRows.some((p) => p.assignmentId === period.assignmentId)) return false;
    this.periodRows.push({ ...period, leftAt: null, lastMessageId: null });
    return true;
  }

  async leave(periodId: string, at: Date, lastMessageId: string) {
    const p = this.periodRows.find((r) => r.id === periodId);
    if (!p || p.leftAt) return false;
    p.leftAt = at;
    p.lastMessageId = lastMessageId;
    return true;
  }

  async add(message: MessageRecord, events: readonly DomainEvent[]) {
    if (message.sourceKey && this.messageRows.some((m) => m.sourceKey === message.sourceKey)) return false;
    this.messageRows.push({ ...message });
    this.events.push(...events);
    const t = this.threadRows.get(message.conversationId)!;
    t.lastMessageAt = message.sentAt;
    return true;
  }

  async message(id: string) {
    return this.messageRows.find((m) => m.id === id) ?? null;
  }

  async messages(q: MessageQuery) {
    const all = this.messageRows
      .filter((m) => m.conversationId === q.conversationId && (q.until === null || m.sentAt <= q.until) && (q.upTo === null || m.id <= q.upTo))
      .sort((a, b) => (a.id < b.id ? -1 : 1));
    if (q.after) return all.filter((m) => m.id > q.after!).slice(0, q.limit + 1);
    const older = q.before ? all.filter((m) => m.id < q.before!) : all;
    return older.slice(Math.max(0, older.length - q.limit - 1));
  }

  async lastMessages(items: readonly { conversationId: string; until: Date | null; upTo: string | null }[]) {
    const out = new Map<string, MessageRecord>();
    for (const { conversationId, until, upTo } of items) {
      const page = await this.messages({ conversationId, until, upTo, limit: 0 });
      if (page.length > 0) out.set(conversationId, page.at(-1)!);
    }
    return out;
  }

  async threads(q: ThreadListQuery) {
    return [...this.threadRows.values()]
      .filter((t) => t.lastMessageAt !== null && (q.customerId === undefined || t.customerId === q.customerId) && (q.orgId === undefined || t.orgId === q.orgId))
      .filter((t) => !q.after || t.lastMessageAt! < q.after.at || (t.lastMessageAt!.getTime() === q.after.at.getTime() && t.id < q.after.id))
      .sort(byActivity)
      .slice(0, q.limit);
  }

  async operatorThreads(orgId: string, userId: string) {
    const ids = new Set(this.periodRows.filter((p) => p.userId === userId).map((p) => p.conversationId));
    return [...this.threadRows.values()].filter((t) => t.orgId === orgId && ids.has(t.id));
  }

  /** `${conversationId}:${userId}` → last read message id. */
  reads = new Map<string, string>();

  async readMarks(userId: string, conversationIds: readonly string[]) {
    return new Map(conversationIds.flatMap((id) => (this.reads.has(`${id}:${userId}`) ? [[id, this.reads.get(`${id}:${userId}`)!] as const] : [])));
  }

  async markRead(conversationId: string, userId: string, messageId: string, _at: Date) {
    const key = `${conversationId}:${userId}`;
    const now = this.reads.get(key);
    if (!now || messageId > now) this.reads.set(key, messageId);
  }

  async unreadCounts(items: readonly UnreadQuery[]) {
    return new Map(
      items.map((q) => [
        q.conversationId,
        this.messageRows.filter(
          (m) =>
            m.conversationId === q.conversationId &&
            m.senderId !== null &&
            m.senderId !== q.userId &&
            (q.after === null || m.id > q.after) &&
            (q.upTo === null || m.id <= q.upTo) &&
            (q.until === null || m.sentAt <= q.until),
        ).length,
      ]),
    );
  }

  async unreadThreads(scope: { customerId?: string; orgId?: string }, userId: string) {
    const threads = [...this.threadRows.values()].filter((t) => (scope.customerId === undefined || t.customerId === scope.customerId) && (scope.orgId === undefined || t.orgId === scope.orgId));
    const counts = await this.unreadCounts(threads.map((t) => ({ conversationId: t.id, userId, after: this.reads.get(`${t.id}:${userId}`) ?? null, upTo: null, until: null })));
    return [...counts.values()].filter((n) => n > 0).length;
  }
}

export class FakeChatBookings implements ChatBookings {
  cards = new Map<string, { card: ChatBookingCard; customerId: string; orgId: string }>();

  async cardsOf(bookingIds: readonly string[]) {
    return new Map(bookingIds.flatMap((id) => (this.cards.has(id) ? [[id, this.cards.get(id)!] as const] : [])));
  }

  async openWith(customerId: string, orgId: string) {
    const open = [...this.cards.values()].find((c) => c.customerId === customerId && c.orgId === orgId && !['completed', 'cancelled', 'expired'].includes(c.card.status));
    return open?.card ?? null;
  }
}

export class FakeChatPeople implements ChatPeople {
  names = new Map<string, string>();
  providers = new Map<string, string>();
  live = new Set<string>();
  /** `${orgId}:${memberId}` → user id */
  members = new Map<string, string>();

  async namesOf(userIds: readonly string[]) {
    return new Map(userIds.map((id) => [id, this.names.get(id) ?? null]));
  }

  async providerNamesOf(orgIds: readonly string[]) {
    return new Map(orgIds.map((id) => [id, this.providers.get(id) ?? null]));
  }

  async isLive(orgId: string) {
    return this.live.has(orgId);
  }

  banned = new Set<string>();

  async isBanned(userId: string) {
    return this.banned.has(userId);
  }

  async userIdOf(orgId: string, memberId: string) {
    return this.members.get(`${orgId}:${memberId}`) ?? null;
  }

  async memberIdOf(orgId: string, userId: string) {
    const found = [...this.members.entries()].find(([key, user]) => key.startsWith(`${orgId}:`) && user === userId);
    return found ? found[0].slice(orgId.length + 1) : null;
  }
}

export class FakeChatPhotos implements ChatPhotos {
  attached: { mediaId: string; by: string; messageId: string }[] = [];
  /** Uploads that fail to attach (not theirs, wrong purpose). */
  refuse = new Map<string, Error>();

  async attach(mediaId: string, by: string, messageId: string) {
    const error = this.refuse.get(mediaId);
    if (error) throw error;
    this.attached.push({ mediaId, by, messageId });
  }

  async photosOf(items: readonly { mediaId: string; messageId: string }[]) {
    return new Map<string, ChatPhoto>(
      items.map(({ mediaId }) => [mediaId, { id: mediaId, status: 'ready', url: `https://files.test/${mediaId}`, thumbnailUrl: null, urlExpiresAt: '2026-12-20T02:00:00.000Z' }]),
    );
  }
}

export class FakeRealtime implements Realtime {
  sent: { rooms: readonly string[]; event: string; payload: unknown }[] = [];

  emit(rooms: readonly string[], event: string, payload: unknown) {
    this.sent.push({ rooms, event, payload });
  }

  disconnect() {}
}
