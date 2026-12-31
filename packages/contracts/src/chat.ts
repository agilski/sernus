import { z } from 'zod';
import { BookingStatus } from './booking.js';
import { BookingReference, Id, UtcTimestamp } from './common.js';
import { MediaStatus } from './media.js';

/**
 * Chat (roadmap 7.2): one thread per customer and provider business, never locked. The customer,
 * the business's Owner and Admins are always in it; an operator joins when given the job and leaves
 * when it ends or moves to someone else, keeping what they could read until then. No read receipts.
 */

export const CHAT_TEXT_MAX = 2000;
export const CHAT_MESSAGES_MAX = 50;
export const CHAT_THREADS_MAX = 20;

export const ChatMessageKind = z.enum(['text', 'photo', 'status', 'booking_card']);
export type ChatMessageKind = z.infer<typeof ChatMessageKind>;

/** Who wrote a message, as both sides see it ("Siti · Admin"). */
export const ChatSenderRole = z.enum(['customer', 'owner', 'admin', 'operator']);
export type ChatSenderRole = z.infer<typeof ChatSenderRole>;

const text = z.string().trim().min(1).max(CHAT_TEXT_MAX);
const caption = z
  .string()
  .trim()
  .max(CHAT_TEXT_MAX)
  .nullish()
  .transform((s) => (s ? s : null));

/**
 * What the apps send. A message with a phone number or WhatsApp link is answered 422
 * `CONTACT_DETAILS` until sent again with `confirmContact: true` (the app asks first).
 */
export const SendMessageRequest = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('text'), body: text, confirmContact: z.boolean().default(false) }),
  z.strictObject({ kind: z.literal('photo'), mediaId: Id, body: caption, confirmContact: z.boolean().default(false) }),
]);
export type SendMessageRequest = z.infer<typeof SendMessageRequest>;

/** Ask a question on a provider profile: the thread with that business (made the first time). */
export const OpenChatRequest = z.strictObject({ orgId: Id });
export type OpenChatRequest = z.infer<typeof OpenChatRequest>;

export const ChatThreadsQuery = z.strictObject({
  cursor: z.string().min(1).max(200).optional(),
  limit: z.coerce.number().int().min(1).max(CHAT_THREADS_MAX).default(CHAT_THREADS_MAX),
});
export type ChatThreadsQuery = z.infer<typeof ChatThreadsQuery>;

/** Marks the thread read for this reader up to a message (15.6). Only ever moves forward; nobody else sees it. */
export const MarkChatReadRequest = z.strictObject({ messageId: Id });
export type MarkChatReadRequest = z.infer<typeof MarkChatReadRequest>;

/** Newest page by default; `before` an id for older ones, `after` an id to catch up. */
export const ChatMessagesQuery = z
  .strictObject({
    before: Id.optional(),
    after: Id.optional(),
    limit: z.coerce.number().int().min(1).max(CHAT_MESSAGES_MAX).default(CHAT_MESSAGES_MAX),
  })
  .refine((q) => q.before === undefined || q.after === undefined, { message: 'Give before or after, not both' });
export type ChatMessagesQuery = z.infer<typeof ChatMessagesQuery>;

/** A booking as its card and the open booking strip show it (always its current state). */
export const ChatBookingCard = z.object({
  id: Id,
  referenceNo: BookingReference,
  serviceTitle: z.string(),
  status: BookingStatus,
  startsAt: UtcTimestamp,
  endsAt: UtcTimestamp,
  allDay: z.boolean(),
});
export type ChatBookingCard = z.infer<typeof ChatBookingCard>;

/**
 * An automatic line. `booking_status`: the booking moved to `to` (the app words it, e.g. "Rudi is on
 * the way" with `name`, the person who moved it); `operator_joined` / `operator_left`: `name` is the operator.
 */
export const ChatStatusLine = z.object({
  event: z.enum(['booking_status', 'operator_joined', 'operator_left']),
  bookingId: Id,
  to: BookingStatus.nullable(),
  actorKind: z.enum(['customer', 'member', 'system']).nullable(),
  name: z.string().nullable(),
});
export type ChatStatusLine = z.infer<typeof ChatStatusLine>;

/** A photo; `url` only once it is ready (it is cleaned first), valid until `urlExpiresAt`. */
export const ChatPhoto = z.object({
  id: Id,
  status: MediaStatus,
  url: z.string().nullable(),
  thumbnailUrl: z.string().nullable(),
  urlExpiresAt: UtcTimestamp.nullable(),
});
export type ChatPhoto = z.infer<typeof ChatPhoto>;

/** One message; the fields that don't apply to its kind are null. `sender` is null for automatic ones. */
export const ChatMessage = z.object({
  id: Id,
  conversationId: Id,
  kind: ChatMessageKind,
  sentAt: UtcTimestamp,
  sender: z.object({ userId: Id, name: z.string().nullable(), role: ChatSenderRole }).nullable(),
  body: z.string().nullable(),
  photo: ChatPhoto.nullable(),
  status: ChatStatusLine.nullable(),
  booking: ChatBookingCard.nullable(),
});
export type ChatMessage = z.infer<typeof ChatMessage>;

/** Oldest first. `hasMore`: older messages exist (newest page, `before`) or newer ones (`after`). */
export const ChatMessagePage = z.object({ items: z.array(ChatMessage), hasMore: z.boolean() });
export type ChatMessagePage = z.infer<typeof ChatMessagePage>;

/**
 * A thread as its reader sees it. `canSend` is false for an operator whose job ended or moved
 * (they read up to `readUntil`); `openBooking` is the customer's booking going with the business;
 * `operators` are the operators in the thread now ("Rudi Alamsyah (technician) is in this chat"),
 * empty for a reader who left.
 */
export const ChatThread = z.object({
  id: Id,
  orgId: Id,
  provider: z.object({ name: z.string().nullable() }),
  customer: z.object({ userId: Id, name: z.string().nullable() }),
  canSend: z.boolean(),
  readUntil: UtcTimestamp.nullable(),
  openBooking: ChatBookingCard.nullable(),
  operators: z.array(z.object({ userId: Id, name: z.string().nullable() })),
});
export type ChatThread = z.infer<typeof ChatThread>;

/**
 * A row of the chat list, latest activity first; threads with no message yet are left out.
 * `unreadCount`: messages from others after the reader's own last read (15.6; no read receipts:
 * nobody else sees it). `senderName` is the last message's writer as named now ("Rudi: …").
 */
export const ChatThreadSummary = z.object({
  id: Id,
  orgId: Id,
  provider: z.object({ name: z.string().nullable() }),
  customer: z.object({ userId: Id, name: z.string().nullable() }),
  lastMessage: z.object({
    id: Id,
    kind: ChatMessageKind,
    body: z.string().nullable(),
    senderId: Id.nullable(),
    senderName: z.string().nullable(),
    senderRole: ChatSenderRole.nullable(),
    sentAt: UtcTimestamp,
  }),
  unreadCount: z.number().int().min(0),
});
export type ChatThreadSummary = z.infer<typeof ChatThreadSummary>;

export const ChatThreadPage = z.object({ items: z.array(ChatThreadSummary), nextCursor: z.string().nullable() });
export type ChatThreadPage = z.infer<typeof ChatThreadPage>;

/** How many of the reader's threads have unread messages (the Chat tab's dot). */
export const ChatUnread = z.object({ threads: z.number().int().min(0) });
export type ChatUnread = z.infer<typeof ChatUnread>;
