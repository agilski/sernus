import type { BookingStatus, ChatMessage, ChatMessageKind, ChatMessagePage, ChatStatusLine, ChatThread } from '@sernus/contracts';
import type { InfiniteData } from '@tanstack/react-query';
import { intlLocale, type Locale } from '@sernus/i18n';

import { dateOn } from './booking-dates';

/** Which day an instant falls on, seen from `now` on the given clock (list times, day rows). */
export function dayKind(iso: string, now: Date, zone: string): 'today' | 'yesterday' | 'earlier' {
  const day = dateOn(iso, zone);
  const today = dateOn(now.toISOString(), zone);
  if (day === today) return 'today';
  const yesterday = dateOn(new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString(), zone);
  return day === yesterday ? 'yesterday' : 'earlier';
}

/** An older chat row's date, as C07 Chats writes it: "4 Nov". */
export const shortDate = (iso: string, locale: Locale, zone: string): string =>
  new Intl.DateTimeFormat(intlLocale(locale), { day: 'numeric', month: 'short', timeZone: zone }).format(new Date(iso));

/** "Rudi Alamsyah" → "Rudi" (list previews, message labels, status lines). */
export const firstName = (name: string): string => name.trim().split(/\s+/)[0] ?? '';

/** Who a list row's preview starts with: "You: …", "Rudi: …", or nobody (automatic lines). */
export function previewSender(
  last: { senderId: string | null; senderName: string | null; kind: ChatMessageKind },
  me: string,
): { kind: 'you' } | { kind: 'name'; name: string } | null {
  if (!last.senderId) return null;
  if (last.senderId === me) return { kind: 'you' };
  return last.senderName ? { kind: 'name', name: firstName(last.senderName) } : null;
}

export type ThreadRow =
  | { type: 'day'; key: string; date: string; at: string }
  | { type: 'message'; key: string; message: ChatMessage; mine: boolean; labelled: boolean };

/** A thread's messages (oldest first) with a day row before each local day; other people's messages carry their name. */
export function threadRows(messages: readonly ChatMessage[], me: string, zone: string): ThreadRow[] {
  const rows: ThreadRow[] = [];
  let day: string | null = null;
  for (const message of messages) {
    const date = dateOn(message.sentAt, zone);
    if (date !== day) {
      rows.push({ type: 'day', key: `day-${date}`, date, at: message.sentAt });
      day = date;
    }
    const mine = message.sender?.userId === me;
    rows.push({ type: 'message', key: message.id, message, mine, labelled: !!message.sender && !mine });
  }
  return rows;
}

export type StatusKey =
  | 'joined'
  | 'left'
  | 'confirmed'
  | 'onTheWay'
  | 'onTheWayNoName'
  | 'started'
  | 'finished'
  | 'completed'
  | 'rescheduled'
  | 'cancelledByYou'
  | 'cancelledByProvider'
  | 'cancelled';

/** An automatic line's words (the app writes them; the API sends only what happened). */
export function statusLine(line: ChatStatusLine): { key: StatusKey; name: string | null } {
  if (line.event === 'operator_joined') return { key: 'joined', name: line.name };
  if (line.event === 'operator_left') return { key: 'left', name: line.name };
  switch (line.to) {
    case 'booked':
      return { key: 'confirmed', name: null };
    case 'on_the_way':
      return line.name ? { key: 'onTheWay', name: firstName(line.name) } : { key: 'onTheWayNoName', name: null };
    case 'on_progress':
      return { key: 'started', name: null };
    case 'finished':
      return { key: 'finished', name: null };
    case 'completed':
      return { key: 'completed', name: null };
    case 'cancelled':
      return { key: line.actorKind === 'customer' ? 'cancelledByYou' : line.actorKind === 'member' ? 'cancelledByProvider' : 'cancelled', name: null };
    default:
      return { key: 'rescheduled', name: null };
  }
}

/** A booking card's title: it always shows the booking as it is now. */
export function cardTitle(status: BookingStatus): 'created' | 'completed' | 'cancelled' {
  if (status === 'completed') return 'completed';
  if (status === 'cancelled') return 'cancelled';
  return 'created';
}

/** The thread header's second line: the operator in the chat now, else the provider's category. */
export function chatSubtitle(operators: ChatThread['operators']): { kind: 'operator'; name: string } | { kind: 'category' } {
  const named = operators.find((o) => o.name);
  return named?.name ? { kind: 'operator', name: named.name } : { kind: 'category' };
}

/** A thread's cached messages: the newest page first, each page oldest first. */
export type MessagePages = InfiniteData<ChatMessagePage, string | undefined>;

/** Every loaded message, oldest first. */
export const messagesOf = (data: MessagePages | undefined): ChatMessage[] => (data ? [...data.pages].reverse().flatMap((p) => p.items) : []);

/** A message that just arrived (sent or pushed), at the end of the newest page; once only, and only into a loaded thread. */
export function addMessage(data: MessagePages | undefined, message: ChatMessage): MessagePages | undefined {
  if (!data) return data;
  if (data.pages.some((p) => p.items.some((m) => m.id === message.id))) return data;
  const [newest, ...older] = data.pages;
  return { ...data, pages: [{ ...(newest ?? { hasMore: false }), items: [...(newest?.items ?? []), message] }, ...older] };
}
