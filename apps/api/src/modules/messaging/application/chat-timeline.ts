import { Inject, Injectable } from '@nestjs/common';
import type { BookingStatus } from '@sernus/contracts';
import { UNIT_OF_WORK, type UnitOfWork } from '../../../shared/application/unit-of-work.js';
import { newId } from '../../../shared/domain/id.js';
import { bookingCard, operatorLine, statusLine, type ChatLine, type MessageRecord } from '../domain/message.js';
import { ChatDelivery } from './chat-delivery.js';
import { ChatViews } from './chat-views.js';
import { CHAT_BOOKINGS, CHAT_PEOPLE, CHAT_REPOSITORY, type ChatBookings, type ChatPeople, type ChatRepository, type PeriodRow, type ThreadRow } from './ports/chat.ports.js';

/** Statuses that end a job: its operator leaves the thread. */
const ENDED = new Set<BookingStatus>(['completed', 'cancelled', 'expired']);

export interface StatusChange {
  changeId: string;
  bookingId: string;
  orgId: string;
  customerId: string;
  from: BookingStatus | null;
  to: BookingStatus;
  actorKind: NonNullable<ChatLine['actorKind']>;
  actorId: string | null;
}

export interface OperatorGiven {
  orgId: string;
  bookingId: string;
  assignmentId: string;
  memberId: string;
}

/**
 * What bookings and jobs write into the thread (worker, from the outbox; each step is added once,
 * so a retried event changes nothing): a card when a booking is made (the thread is made too if
 * needed), a line for every later status change (owner decided), and the operator joining when
 * given the job and leaving when it ends or moves.
 */
@Injectable()
export class ChatTimeline {
  constructor(
    @Inject(CHAT_REPOSITORY) private readonly chats: ChatRepository,
    @Inject(CHAT_BOOKINGS) private readonly bookings: ChatBookings,
    @Inject(CHAT_PEOPLE) private readonly people: ChatPeople,
    private readonly views: ChatViews,
    private readonly delivery: ChatDelivery,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
  ) {}

  async bookingStatus(c: StatusChange, now: Date): Promise<void> {
    const thread = await this.chats.ensureThread(c.customerId, c.orgId, now);
    const base = { id: newId(), conversationId: thread.id, bookingId: c.bookingId, now };
    const message =
      c.from === null ? bookingCard(base) : statusLine({ ...base, changeId: c.changeId, to: c.to, actorKind: c.actorKind, actorId: c.actorId });
    if (await this.chats.add(message, [])) await this.send(thread, message);
    if (!ENDED.has(c.to)) return;
    for (const period of await this.chats.openPeriodsOf(c.bookingId)) await this.leave(thread, period, now);
  }

  async operatorAssigned(a: OperatorGiven, now: Date): Promise<void> {
    const booking = (await this.bookings.cardsOf([a.bookingId])).get(a.bookingId);
    if (!booking) return;
    const thread = await this.chats.ensureThread(booking.customerId, booking.orgId, now);
    for (const period of await this.chats.openPeriodsOf(a.bookingId)) {
      if (period.assignmentId !== a.assignmentId) await this.leave(thread, period, now);
    }
    // Given after the booking ended (events raced): nobody joins.
    if (ENDED.has(booking.card.status)) return;
    const userId = await this.people.userIdOf(a.orgId, a.memberId);
    if (!userId) return;
    const line = operatorLine({ id: newId(), conversationId: thread.id, bookingId: a.bookingId, assignmentId: a.assignmentId, userId, event: 'operator_joined', now });
    const added = await this.uow.run(async () => {
      await this.chats.join({ id: newId(), conversationId: thread.id, assignmentId: a.assignmentId, bookingId: a.bookingId, memberId: a.memberId, userId, joinedAt: now });
      return this.chats.add(line, []);
    });
    if (added) await this.send(thread, line);
  }

  private async leave(thread: ThreadRow, period: PeriodRow, now: Date): Promise<void> {
    const line = operatorLine({
      id: newId(),
      conversationId: thread.id,
      bookingId: period.bookingId,
      assignmentId: period.assignmentId,
      userId: period.userId,
      event: 'operator_left',
      now,
    });
    const added = await this.uow.run(async () => {
      await this.chats.leave(period.id, now, line.id);
      return this.chats.add(line, []);
    });
    if (added) await this.send(thread, line, [period.userId]);
  }

  private async send(thread: ThreadRow, message: MessageRecord, also: readonly string[] = []): Promise<void> {
    const [view] = await this.views.messages([message]);
    await this.delivery.deliver(thread, view!, also);
  }
}
