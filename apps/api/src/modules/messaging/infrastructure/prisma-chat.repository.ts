import { Injectable } from '@nestjs/common';
import type { ChatSenderRole } from '@sernus/contracts';
import { Prisma } from '../../../generated/prisma/client.js';
import type { DomainEvent } from '../../../shared/domain/domain-event.js';
import { newId } from '../../../shared/domain/id.js';
import { OutboxWriter } from '../../../shared/infrastructure/outbox/outbox.writer.js';
import { PrismaTransactions } from '../../../shared/infrastructure/prisma/prisma-transactions.js';
import type { ChatRepository, MessageQuery, PeriodRow, ReadLimit, ThreadListQuery, ThreadRow, UnreadQuery } from '../application/ports/chat.ports.js';
import type { ChatLine, MessageRecord } from '../domain/message.js';

type MessageRow = Prisma.MessageGetPayload<object>;
type MemberRow = Prisma.ConversationMemberGetPayload<object>;

const toThread = (r: { id: string; customerId: string; orgId: string; lastMessageAt: Date | null }): ThreadRow => ({
  id: r.id,
  customerId: r.customerId,
  orgId: r.orgId,
  lastMessageAt: r.lastMessageAt,
});

const toPeriod = (r: MemberRow): PeriodRow => ({
  id: r.id,
  conversationId: r.conversationId,
  assignmentId: r.assignmentId,
  bookingId: r.bookingId,
  memberId: r.memberId,
  userId: r.userId,
  joinedAt: r.joinedAt,
  leftAt: r.leftAt,
  lastMessageId: r.lastMessageId,
});

const toMessage = (r: MessageRow): MessageRecord => ({
  id: r.id,
  conversationId: r.conversationId,
  kind: r.kind,
  senderId: r.senderId,
  senderRole: r.senderRole as ChatSenderRole | null,
  body: r.body,
  mediaId: r.mediaId,
  bookingId: r.bookingId,
  line: (r.line as ChatLine | null) ?? null,
  sourceKey: r.sourceKey,
  sentAt: r.sentAt,
});

const within = (l: ReadLimit): Prisma.MessageWhereInput => ({
  ...(l.upTo !== null && { id: { lte: l.upTo } }),
  ...(l.until !== null && { sentAt: { lte: l.until } }),
});

/** The messaging schema. Writes join the caller's unit of work; "once" writes use ON CONFLICT DO NOTHING, so they never break it. */
@Injectable()
export class PrismaChatRepository implements ChatRepository {
  constructor(
    private readonly tx: PrismaTransactions,
    private readonly outbox: OutboxWriter,
  ) {}

  async thread(id: string) {
    const row = await this.tx.client.conversation.findUnique({ where: { id } });
    return row ? toThread(row) : null;
  }

  async ensureThread(customerId: string, orgId: string, now: Date) {
    const db = this.tx.client;
    await db.conversation.createMany({ data: [{ id: newId(), customerId, orgId, createdAt: now }], skipDuplicates: true });
    return toThread(await db.conversation.findUniqueOrThrow({ where: { customerId_orgId: { customerId, orgId } } }));
  }

  async periods(conversationId: string) {
    return (await this.tx.client.conversationMember.findMany({ where: { conversationId }, orderBy: { joinedAt: 'asc' } })).map(toPeriod);
  }

  async openPeriodsOf(bookingId: string) {
    return (await this.tx.client.conversationMember.findMany({ where: { bookingId, leftAt: null }, orderBy: { joinedAt: 'asc' } })).map(toPeriod);
  }

  async join(p: Omit<PeriodRow, 'leftAt' | 'lastMessageId'>) {
    const { count } = await this.tx.client.conversationMember.createMany({ data: [{ ...p }], skipDuplicates: true });
    return count === 1;
  }

  async leave(periodId: string, at: Date, lastMessageId: string) {
    const { count } = await this.tx.client.conversationMember.updateMany({ where: { id: periodId, leftAt: null }, data: { leftAt: at, lastMessageId } });
    return count === 1;
  }

  async add(m: MessageRecord, events: readonly DomainEvent[]) {
    return this.tx.run(async () => {
      const db = this.tx.client;
      const { count } = await db.message.createMany({
        data: [
          {
            id: m.id,
            conversationId: m.conversationId,
            kind: m.kind,
            senderId: m.senderId,
            senderRole: m.senderRole,
            body: m.body,
            mediaId: m.mediaId,
            bookingId: m.bookingId,
            line: m.line ? { ...m.line } : Prisma.DbNull,
            sourceKey: m.sourceKey,
            sentAt: m.sentAt,
          },
        ],
        skipDuplicates: true,
      });
      if (count === 0) return false;
      // Never moves back (a slow writer saving an older message).
      await db.conversation.updateMany({
        where: { id: m.conversationId, OR: [{ lastMessageAt: null }, { lastMessageAt: { lt: m.sentAt } }] },
        data: { lastMessageAt: m.sentAt },
      });
      await this.outbox.append(db, events);
      return true;
    });
  }

  async message(id: string) {
    const row = await this.tx.client.message.findUnique({ where: { id } });
    return row ? toMessage(row) : null;
  }

  async messages(q: MessageQuery) {
    const base: Prisma.MessageWhereInput = { conversationId: q.conversationId, AND: [within(q)] };
    if (q.after !== undefined) {
      const rows = await this.tx.client.message.findMany({ where: { ...base, id: { gt: q.after } }, orderBy: { id: 'asc' }, take: q.limit + 1 });
      return rows.map(toMessage);
    }
    const rows = await this.tx.client.message.findMany({
      where: { ...base, ...(q.before !== undefined && { id: { lt: q.before } }) },
      orderBy: { id: 'desc' },
      take: q.limit + 1,
    });
    return rows.reverse().map(toMessage);
  }

  async lastMessages(items: readonly ({ conversationId: string } & ReadLimit)[]) {
    const found = await Promise.all(
      items.map((i) => this.tx.client.message.findFirst({ where: { conversationId: i.conversationId, AND: [within(i)] }, orderBy: { id: 'desc' } })),
    );
    return new Map(found.flatMap((row) => (row ? [[row.conversationId, toMessage(row)] as const] : [])));
  }

  async threads(q: ThreadListQuery) {
    const rows = await this.tx.client.conversation.findMany({
      where: {
        ...(q.customerId !== undefined && { customerId: q.customerId }),
        ...(q.orgId !== undefined && { orgId: q.orgId }),
        lastMessageAt: { not: null },
        ...(q.after && { OR: [{ lastMessageAt: { lt: q.after.at } }, { lastMessageAt: q.after.at, id: { lt: q.after.id } }] }),
      },
      orderBy: [{ lastMessageAt: 'desc' }, { id: 'desc' }],
      take: q.limit,
    });
    return rows.map(toThread);
  }

  async operatorThreads(orgId: string, userId: string) {
    const rows = await this.tx.client.conversation.findMany({ where: { orgId, members: { some: { userId } } }, take: 500 });
    return rows.map(toThread);
  }

  async readMarks(userId: string, conversationIds: readonly string[]) {
    if (conversationIds.length === 0) return new Map<string, string>();
    const rows = await this.tx.client.conversationRead.findMany({ where: { userId, conversationId: { in: [...conversationIds] } } });
    return new Map(rows.map((r) => [r.conversationId, r.lastReadMessageId] as const));
  }

  async markRead(conversationId: string, userId: string, messageId: string, at: Date) {
    // UUIDv7 ids sort by time, so the larger id is the later message: the mark never moves back.
    await this.tx.client.$executeRaw`
      INSERT INTO messaging.conversation_reads (conversation_id, user_id, last_read_message_id, read_at)
      VALUES (${conversationId}::uuid, ${userId}::uuid, ${messageId}::uuid, ${at})
      ON CONFLICT (conversation_id, user_id) DO UPDATE
        SET last_read_message_id = EXCLUDED.last_read_message_id, read_at = EXCLUDED.read_at
        WHERE EXCLUDED.last_read_message_id > messaging.conversation_reads.last_read_message_id`;
  }

  async unreadCounts(items: readonly UnreadQuery[]) {
    const counts = await Promise.all(
      items.map(async (q) => {
        const n = await this.tx.client.message.count({
          where: {
            conversationId: q.conversationId,
            AND: [within(q), { senderId: { not: null } }, { senderId: { not: q.userId } }, ...(q.after !== null ? [{ id: { gt: q.after } }] : [])],
          },
        });
        return [q.conversationId, n] as const;
      }),
    );
    return new Map(counts);
  }

  async unreadThreads(scope: { customerId?: string; orgId?: string }, userId: string) {
    const where = scope.customerId !== undefined ? Prisma.sql`c.customer_id = ${scope.customerId}::uuid` : Prisma.sql`c.org_id = ${scope.orgId}::uuid`;
    const [row] = await this.tx.client.$queryRaw<{ n: number }[]>`
      SELECT count(*)::int AS n
      FROM messaging.conversations c
      LEFT JOIN messaging.conversation_reads r ON r.conversation_id = c.id AND r.user_id = ${userId}::uuid
      WHERE ${where} AND c.last_message_at IS NOT NULL
        AND EXISTS (
          SELECT 1 FROM messaging.messages m
          WHERE m.conversation_id = c.id AND m.sender_id IS NOT NULL AND m.sender_id <> ${userId}::uuid
            AND (r.last_read_message_id IS NULL OR m.id > r.last_read_message_id))`;
    return row?.n ?? 0;
  }
}
