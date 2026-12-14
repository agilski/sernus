import type { BookingStatus, ChatMessageKind, ChatSenderRole, SendMessageRequest } from '@sernus/contracts';
import type { DomainEvent } from '../../../shared/domain/domain-event.js';
import { NotFoundError, RuleViolationError } from '../../../shared/domain/errors.js';
import type { ChatAccess } from './chat-access.js';
import { mentionsContactDetails } from './contact-details.js';

/** An automatic line's facts; the apps word it in the reader's language, names looked up when read. */
export interface ChatLine {
  event: 'booking_status' | 'operator_joined' | 'operator_left';
  bookingId: string;
  to: BookingStatus | null;
  actorKind: 'customer' | 'member' | 'system' | null;
  /** Who moved the booking, or the operator who joined or left. */
  userId: string | null;
}

export interface MessageRecord {
  id: string;
  conversationId: string;
  kind: ChatMessageKind;
  senderId: string | null;
  senderRole: ChatSenderRole | null;
  body: string | null;
  mediaId: string | null;
  bookingId: string | null;
  line: ChatLine | null;
  /** Automatic messages only: what made it (`status:<changeId>`…), so a retried handler adds it once. */
  sourceKey: string | null;
  sentAt: Date;
}

/** A person's message (push comes from it in 10.2). Ids only: the text stays in the table. */
export type MessageSent = DomainEvent<
  'MessageSent',
  { messageId: string; conversationId: string; orgId: string; customerId: string; senderId: string; senderRole: ChatSenderRole; kind: ChatMessageKind }
>;

interface Thread {
  id: string;
  orgId: string;
  customerId: string;
}

/**
 * A text or photo from someone in the thread: not found without access, CHAT_READ_ONLY for an
 * operator whose job ended or moved, CONTACT_DETAILS for a phone number or WhatsApp link until the
 * sender confirms (owner decided: warn the sender, never block).
 */
export const writeMessage = (input: {
  id: string;
  thread: Thread;
  senderId: string;
  access: ChatAccess | null;
  request: SendMessageRequest;
  now: Date;
}): { message: MessageRecord; event: MessageSent } => {
  const { id, thread, senderId, access, request, now } = input;
  if (!access) throw new NotFoundError('No such chat');
  if (!access.canSend) throw new RuleViolationError('CHAT_READ_ONLY', 'You can read this chat but no longer send to it');
  if (!request.confirmContact && request.body !== null && mentionsContactDetails(request.body)) {
    throw new RuleViolationError('CONTACT_DETAILS', 'The message has a phone number or WhatsApp link; send it again to confirm');
  }
  const message: MessageRecord = {
    id,
    conversationId: thread.id,
    kind: request.kind,
    senderId,
    senderRole: access.role,
    body: request.body,
    mediaId: request.kind === 'photo' ? request.mediaId : null,
    bookingId: null,
    line: null,
    sourceKey: null,
    sentAt: now,
  };
  const event: MessageSent = {
    type: 'MessageSent',
    occurredAt: now,
    payload: { messageId: id, conversationId: thread.id, orgId: thread.orgId, customerId: thread.customerId, senderId, senderRole: access.role, kind: request.kind },
  };
  return { message, event };
};

const automatic = (o: { id: string; conversationId: string; kind: ChatMessageKind; bookingId: string; line: ChatLine | null; sourceKey: string; now: Date }): MessageRecord => ({
  id: o.id,
  conversationId: o.conversationId,
  kind: o.kind,
  senderId: null,
  senderRole: null,
  body: null,
  mediaId: null,
  bookingId: o.bookingId,
  line: o.line,
  sourceKey: o.sourceKey,
  sentAt: o.now,
});

/** The card a booking gets in the thread when it is made (it always shows the booking as it is now). */
export const bookingCard = (o: { id: string; conversationId: string; bookingId: string; now: Date }): MessageRecord =>
  automatic({ ...o, kind: 'booking_card', line: null, sourceKey: `card:${o.bookingId}` });

/** A line for a booking's status change (owner decided: every one after it is made). */
export const statusLine = (o: {
  id: string;
  conversationId: string;
  bookingId: string;
  changeId: string;
  to: BookingStatus;
  actorKind: ChatLine['actorKind'];
  actorId: string | null;
  now: Date;
}): MessageRecord =>
  automatic({
    ...o,
    kind: 'status',
    line: { event: 'booking_status', bookingId: o.bookingId, to: o.to, actorKind: o.actorKind, userId: o.actorId },
    sourceKey: `status:${o.changeId}`,
  });

/** An operator joining (given the job) or leaving (it ended or moved). */
export const operatorLine = (o: {
  id: string;
  conversationId: string;
  bookingId: string;
  assignmentId: string;
  userId: string;
  event: 'operator_joined' | 'operator_left';
  now: Date;
}): MessageRecord =>
  automatic({
    ...o,
    kind: 'status',
    line: { event: o.event, bookingId: o.bookingId, to: null, actorKind: null, userId: o.userId },
    sourceKey: `${o.event}:${o.assignmentId}`,
  });
