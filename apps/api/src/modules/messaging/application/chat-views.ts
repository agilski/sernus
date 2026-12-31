import { Inject, Injectable } from '@nestjs/common';
import type { ChatMessage, ChatThreadSummary } from '@sernus/contracts';
import type { MessageRecord } from '../domain/message.js';
import { CHAT_BOOKINGS, CHAT_PEOPLE, CHAT_PHOTOS, type ChatBookings, type ChatPeople, type ChatPhotos, type ThreadRow } from './ports/chat.ports.js';

/**
 * Messages and list rows as every reader sees them (the same for all, so one copy goes to every
 * room): names looked up now (a deleted account has none), cards with the booking as it is now,
 * photo links once the photo is ready.
 */
@Injectable()
export class ChatViews {
  constructor(
    @Inject(CHAT_BOOKINGS) private readonly bookings: ChatBookings,
    @Inject(CHAT_PEOPLE) private readonly people: ChatPeople,
    @Inject(CHAT_PHOTOS) private readonly photos: ChatPhotos,
  ) {}

  /** `liveBookings` false (a reader who left): cards without the booking as it is now. */
  async messages(records: readonly MessageRecord[], { liveBookings = true }: { liveBookings?: boolean } = {}): Promise<ChatMessage[]> {
    const userIds = records.flatMap((m) => [m.senderId, m.line?.userId ?? null]).filter((id): id is string => id !== null);
    const [names, cards, photos] = await Promise.all([
      this.people.namesOf([...new Set(userIds)]),
      this.bookings.cardsOf([...new Set(records.flatMap((m) => (m.kind === 'booking_card' && m.bookingId ? [m.bookingId] : [])))]),
      this.photos.photosOf(records.flatMap((m) => (m.mediaId ? [{ mediaId: m.mediaId, messageId: m.id }] : []))),
    ]);
    return records.map((m) => ({
      id: m.id,
      conversationId: m.conversationId,
      kind: m.kind,
      sentAt: m.sentAt.toISOString(),
      sender: m.senderId && m.senderRole ? { userId: m.senderId, name: names.get(m.senderId) ?? null, role: m.senderRole } : null,
      body: m.body,
      photo: m.mediaId ? (photos.get(m.mediaId) ?? null) : null,
      status: m.line
        ? { event: m.line.event, bookingId: m.line.bookingId, to: m.line.to, actorKind: m.line.actorKind, name: m.line.userId ? (names.get(m.line.userId) ?? null) : null }
        : null,
      booking: liveBookings && m.kind === 'booking_card' && m.bookingId ? (cards.get(m.bookingId)?.card ?? null) : null,
    }));
  }

  async summaries(rows: readonly { thread: ThreadRow; last: MessageRecord; unreadCount: number }[]): Promise<ChatThreadSummary[]> {
    const senders = rows.flatMap((r) => (r.last.senderId ? [r.last.senderId] : []));
    const [customers, providers] = await Promise.all([
      this.people.namesOf([...new Set([...rows.map((r) => r.thread.customerId), ...senders])]),
      this.people.providerNamesOf([...new Set(rows.map((r) => r.thread.orgId))]),
    ]);
    return rows.map(({ thread, last, unreadCount }) => ({
      id: thread.id,
      orgId: thread.orgId,
      provider: { name: providers.get(thread.orgId) ?? null },
      customer: { userId: thread.customerId, name: customers.get(thread.customerId) ?? null },
      lastMessage: {
        id: last.id,
        kind: last.kind,
        body: last.body,
        senderId: last.senderId,
        senderName: last.senderId ? (customers.get(last.senderId) ?? null) : null,
        senderRole: last.senderRole,
        sentAt: last.sentAt.toISOString(),
      },
      unreadCount,
    }));
  }
}
