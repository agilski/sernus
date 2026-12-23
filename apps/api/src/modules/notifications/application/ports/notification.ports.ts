import type { Locale, NotificationCategory, NotificationChannel, NotificationKind, NotificationLink, NotificationTab, NotificationTone } from '@sernus/contracts';
import type { BookingFacts, Facts, NotificationType, Planned } from '../../domain/notification-rules.js';

/** A line to store, from one event. */
export interface NewNotification {
  id: string;
  eventId: string;
  at: Date;
  planned: Planned;
}

export interface NotificationRow {
  id: string;
  recipientKey: string;
  orgId: string;
  kind: NotificationKind;
  type: NotificationType;
  category: NotificationCategory;
  tone: NotificationTone;
  link: NotificationLink;
  facts: Facts;
  key: string | null;
  actorUserId: string | null;
  createdAt: Date;
  resolvedAt: Date | null;
  /** For the reader the row was read for; null elsewhere. */
  readAt: Date | null;
}

/**
 * Who is reading: their own lines (`u:<userId>`; for staff only those of the business they read as,
 * so a member who moves to another business doesn't take its lines along), and for the Owner and
 * Admins the business's shared lines (`m:<orgId>`) except the ones they caused themselves.
 */
export interface Reader {
  userId: string;
  /** Staff: the business of their membership; customers: null. */
  orgId: string | null;
  manager: boolean;
}

export interface UpdatesPage {
  /** Strictly older than this line (createdAt, then id). */
  before?: { at: Date; id: string };
  limit: number;
}

export interface NotificationStore {
  /**
   * Stores the lines, each once per event, recipient and type (delivery is at least once). A Needs
   * action item whose work is already done (resolved key) or already open is skipped; a collapsing
   * line refreshes its open twin (newer time and facts, unread again). Returns what was stored.
   */
  add(items: readonly NewNotification[]): Promise<NotificationRow[]>;
  /** Marks the open Needs action items with these keys done, and remembers the keys for late adds. */
  resolve(keys: readonly string[], at: Date): Promise<void>;

  /** Updates, newest first (for customers every line is an update). */
  updates(reader: Reader, page: UpdatesPage): Promise<NotificationRow[]>;
  /** Every open Needs action item, oldest first. */
  openActions(reader: Reader): Promise<NotificationRow[]>;
  /** Marks lines the reader can see as read (all of them, or these ids). */
  markRead(reader: Reader, ids: readonly string[] | 'all', at: Date): Promise<void>;
  counts(reader: Reader): Promise<{ openActions: number; unreadUpdates: number }>;
  /** The newest visible line per topic (for the menu dots). */
  newestByCategory(reader: Reader): Promise<Map<NotificationCategory, Date>>;

  tabVisits(userId: string): Promise<Map<NotificationTab, Date>>;
  visitTab(userId: string, tab: NotificationTab, at: Date): Promise<void>;

  /** Only the channels the user changed from the default. */
  preferences(userId: string): Promise<Partial<Record<NotificationChannel, boolean>>>;
  setPreferences(userId: string, changes: Partial<Record<NotificationChannel, boolean>>): Promise<void>;

  /** These lines (any reader), for sending their pushes. */
  byIds(ids: readonly string[]): Promise<NotificationRow[]>;
  /** The open Needs action items with these keys (a reminder pushes them again). */
  openByKeys(keys: readonly string[]): Promise<NotificationRow[]>;
  /** Who of these accounts has read the line. */
  readBy(notificationId: string, userIds: readonly string[]): Promise<Set<string>>;

  /** Deletes updates and resolved items made before `before` (open Needs action stays). */
  purge(before: Date): Promise<number>;
}

export const NOTIFICATION_STORE = Symbol('NotificationStore');

/** What the lines mention, asked of the modules that own it (through their exported services). */
export interface NotificationFacts {
  booking(bookingId: string): Promise<BookingFacts | null>;
  names(userIds: readonly string[]): Promise<Map<string, string | null>>;
  /** The member on the job (active, or the one that ended with the booking) as an account. */
  operatorOf(bookingId: string, orgId: string): Promise<{ userId: string; name: string | null } | null>;
  memberUserId(orgId: string, memberId: string): Promise<string | null>;
  businessName(orgId: string): Promise<string | null>;
  /** Sernus's reason while the business is suspended (13.3); null otherwise. */
  suspensionReason(orgId: string): Promise<string | null>;
  localeOf(userId: string): Promise<Locale>;
}

export const NOTIFICATION_FACTS = Symbol('NotificationFacts');

/** Tells open apps a line arrived (`notification.created` to the user's or the business's room). */
export interface NotificationSignal {
  created(rows: readonly NotificationRow[]): void;
}

export const NOTIFICATION_SIGNAL = Symbol('NotificationSignal');
