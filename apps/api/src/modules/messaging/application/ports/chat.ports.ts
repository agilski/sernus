import type { ChatBookingCard, ChatPhoto } from '@sernus/contracts';
import type { DomainEvent } from '../../../../shared/domain/domain-event.js';
import type { OperatorPeriod } from '../../domain/chat-access.js';
import type { MessageRecord } from '../../domain/message.js';

export interface ThreadRow {
  id: string;
  customerId: string;
  orgId: string;
  lastMessageAt: Date | null;
}

/** An operator's time in a thread (one per assignment). */
export interface PeriodRow extends OperatorPeriod {
  id: string;
  conversationId: string;
  assignmentId: string;
  bookingId: string;
  memberId: string;
}

/** A page of a chat list: latest activity first, after the previous page's last (`at`, `id`). */
export interface ThreadListQuery {
  customerId?: string;
  orgId?: string;
  after?: { at: Date; id: string };
  limit: number;
}

/** What a reader who left may see: messages up to `upTo` (their leaving line) and sent by `until`. */
export interface ReadLimit {
  upTo: string | null;
  until: Date | null;
}

/** Messages of a thread by id: the newest `limit`, or `before` / `after` an id; none past the reader's limit. */
export interface MessageQuery extends ReadLimit {
  conversationId: string;
  before?: string;
  after?: string;
  limit: number;
}

/**
 * Threads, operator periods and messages (messaging schema). Writes join the caller's unit of work,
 * so a photo's attach and its message commit together.
 */
export interface ChatRepository {
  thread(id: string): Promise<ThreadRow | null>;
  /** The thread of a customer and business, made the first time (one per pair, safe under races). */
  ensureThread(customerId: string, orgId: string, now: Date): Promise<ThreadRow>;
  periods(conversationId: string): Promise<PeriodRow[]>;
  /** Periods of this booking's job not ended yet. */
  openPeriodsOf(bookingId: string): Promise<PeriodRow[]>;
  /** False when this assignment already has its period (a retried event). */
  join(period: Omit<PeriodRow, 'leftAt' | 'lastMessageId'>): Promise<boolean>;
  /** Ends it with its leaving line; false when it had ended already. */
  leave(periodId: string, at: Date, lastMessageId: string): Promise<boolean>;
  /** Saves a message, moves the thread's last activity and writes `events` to the outbox; false when an automatic one exists already. */
  add(message: MessageRecord, events: readonly DomainEvent[]): Promise<boolean>;
  message(id: string): Promise<MessageRecord | null>;
  /** Oldest first, at most `limit + 1` (one more tells whether there are more). */
  messages(q: MessageQuery): Promise<MessageRecord[]>;
  /** Each thread's last message within its reader's limit. */
  lastMessages(items: readonly ({ conversationId: string } & ReadLimit)[]): Promise<Map<string, MessageRecord>>;
  /** Threads with a message, latest activity first. */
  threads(q: ThreadListQuery): Promise<ThreadRow[]>;
  /** Every thread of the business where this account was ever an operator. */
  operatorThreads(orgId: string, userId: string): Promise<ThreadRow[]>;
}

export const CHAT_REPOSITORY = Symbol('ChatRepository');

/** Bookings as chat shows them (booking's BookingCards). */
export interface ChatBookings {
  cardsOf(bookingIds: readonly string[]): Promise<Map<string, { card: ChatBookingCard; customerId: string; orgId: string }>>;
  openWith(customerId: string, orgId: string): Promise<ChatBookingCard | null>;
}

export const CHAT_BOOKINGS = Symbol('ChatBookings');

/** Names and teams (identity's AccountDirectory, providers' ProviderDirectory and TeamRoster). */
export interface ChatPeople {
  namesOf(userIds: readonly string[]): Promise<Map<string, string | null>>;
  providerNamesOf(orgIds: readonly string[]): Promise<Map<string, string | null>>;
  isLive(orgId: string): Promise<boolean>;
  /** Banned by Sernus (13.3): the customer can read their chats but not start or write in one. */
  isBanned(userId: string): Promise<boolean>;
  userIdOf(orgId: string, memberId: string): Promise<string | null>;
  /** The account's active membership in this team, else null (live delivery only to current members). */
  memberIdOf(orgId: string, userId: string): Promise<string | null>;
}

export const CHAT_PEOPLE = Symbol('ChatPeople');

/** Chat photos (media's MediaService): attach an upload to its message, and links for readers. */
export interface ChatPhotos {
  attach(mediaId: string, by: string, messageId: string): Promise<void>;
  photosOf(items: readonly { mediaId: string; messageId: string }[]): Promise<Map<string, ChatPhoto>>;
}

export const CHAT_PHOTOS = Symbol('ChatPhotos');
