import { z } from 'zod';
import { Id, UtcTimestamp } from './common.js';

/**
 * In-app notifications (roadmap 10.1). Customers get one flat list. Provider staff get Needs action
 * (`kind: 'action'`: stays until the work is done, then resolves by itself) and Updates (newest first;
 * the app groups them by day in the reader's time zone). The server words every line in the reader's
 * language when the list loads, so `title` and `body` are ready to show.
 */

export const NOTIFICATIONS_PAGE_MAX = 50;
/** Read and resolved items are deleted this long after they were made (open Needs action stays). */
export const NOTIFICATION_RETENTION_DAYS = 90;

export const NotificationKind = z.enum(['update', 'action']);
export type NotificationKind = z.infer<typeof NotificationKind>;

/** The topic: picks the icon (design.md → Notification icons), the menu tab and the push channel. */
export const NotificationCategory = z.enum(['booking', 'quote', 'payment', 'job', 'photos', 'chat', 'review', 'team', 'report']);
export type NotificationCategory = z.infer<typeof NotificationCategory>;

/** The icon's colour: info (needs nothing), action (something to do), problem, done. */
export const NotificationTone = z.enum(['info', 'action', 'problem', 'done']);
export type NotificationTone = z.infer<typeof NotificationTone>;

/** Where tapping it leads. */
export const NotificationLink = z.object({
  /** `account`: the customer's own account (a Sernus warning or ban, 13.3), id = their user id. */
  /** `payment_methods`: the business's Payment methods (a Sernus re-review, 13.3), id = the business id. */
  type: z.enum(['booking', 'conversation', 'day_off_request', 'team', 'review', 'report', 'statement', 'business', 'account', 'payment_methods']),
  id: Id,
});
export type NotificationLink = z.infer<typeof NotificationLink>;

export const NotificationView = z.object({
  id: Id,
  kind: NotificationKind,
  category: NotificationCategory,
  tone: NotificationTone,
  title: z.string(),
  body: z.string(),
  link: NotificationLink,
  /** For a refreshed line (one per chat), when it last changed. */
  createdAt: UtcTimestamp,
  /** When this reader opened it or marked it read; null = unread (highlighted). */
  readAt: UtcTimestamp.nullable(),
  /** Needs action only: when the work was done. Open items have null. */
  resolvedAt: UtcTimestamp.nullable(),
});
export type NotificationView = z.infer<typeof NotificationView>;

export const NotificationListQuery = z.object({ cursor: z.string().min(1).max(200).optional() });
export type NotificationListQuery = z.infer<typeof NotificationListQuery>;

/** C05: one list, newest first. */
export const CustomerNotificationPage = z.object({ items: z.array(NotificationView), nextCursor: z.string().nullable() });
export type CustomerNotificationPage = z.infer<typeof CustomerNotificationPage>;

/**
 * P09: every open Needs action item (oldest first, all of them, on the first page only) and a page of
 * Updates (newest first). `needsAction` empty = "All caught up".
 */
export const ProviderNotificationPage = z.object({
  needsAction: z.array(NotificationView),
  updates: z.array(NotificationView),
  nextCursor: z.string().nullable(),
});
export type ProviderNotificationPage = z.infer<typeof ProviderNotificationPage>;

export const CustomerTab = z.enum(['bookings', 'chat']);
export type CustomerTab = z.infer<typeof CustomerTab>;
export const ProviderTab = z.enum(['bookings', 'jobs', 'quotes', 'chat', 'team']);
export type ProviderTab = z.infer<typeof ProviderTab>;
export const NotificationTab = z.union([CustomerTab, ProviderTab]);
export type NotificationTab = z.infer<typeof NotificationTab>;

/** Which tab a topic's red dot sits on. Reviews and reports have no tab: only the bell. */
export const CATEGORY_TAB: {
  customer: Partial<Record<NotificationCategory, CustomerTab>>;
  provider: Partial<Record<NotificationCategory, ProviderTab>>;
} = {
  customer: { booking: 'bookings', quote: 'bookings', job: 'bookings', photos: 'bookings', payment: 'bookings', chat: 'chat' },
  provider: { booking: 'bookings', payment: 'bookings', job: 'jobs', photos: 'jobs', quote: 'quotes', chat: 'chat', team: 'team' },
};

/**
 * The bell and the menu dots. `bellCount`: provider = open Needs action + unread Updates; customer =
 * unread. `dots`: a tab with something new since the reader last opened it.
 */
export const NotificationSummary = z.object({
  bellCount: z.number().int().nonnegative(),
  dots: z.record(z.string(), z.boolean()),
});
export type NotificationSummary = z.infer<typeof NotificationSummary>;

export const MarkNotificationsReadRequest = z.union([
  z.strictObject({ ids: z.array(Id).min(1).max(NOTIFICATIONS_PAGE_MAX) }),
  z.strictObject({ all: z.literal(true) }),
]);
export type MarkNotificationsReadRequest = z.infer<typeof MarkNotificationsReadRequest>;

/** Push channels (push itself comes with 10.2). The in-app list always gets everything. */
export const NotificationChannel = z.enum(['bookings_quotes', 'payments', 'chat', 'team', 'news']);
export type NotificationChannel = z.infer<typeof NotificationChannel>;

export const CATEGORY_CHANNEL: Record<NotificationCategory, NotificationChannel> = {
  booking: 'bookings_quotes',
  quote: 'bookings_quotes',
  job: 'bookings_quotes',
  photos: 'bookings_quotes',
  review: 'bookings_quotes',
  payment: 'payments',
  chat: 'chat',
  team: 'team',
  report: 'bookings_quotes',
};

/** News (promotions) waits for the user to switch it on. */
export const DEFAULT_CHANNELS: Record<NotificationChannel, boolean> = { bookings_quotes: true, payments: true, chat: true, team: true, news: false };

export const NotificationPreferences = z.object({
  channels: z.object(Object.fromEntries(NotificationChannel.options.map((c) => [c, z.boolean()])) as Record<NotificationChannel, z.ZodBoolean>),
});
export type NotificationPreferences = z.infer<typeof NotificationPreferences>;

export const UpdateNotificationPreferencesRequest = z.strictObject({
  channels: z
    .strictObject(Object.fromEntries(NotificationChannel.options.map((c) => [c, z.boolean().optional()])) as Record<NotificationChannel, z.ZodOptional<z.ZodBoolean>>)
    .refine((c) => Object.values(c).some((v) => v !== undefined), { message: 'Name at least one channel' }),
});
export type UpdateNotificationPreferencesRequest = z.infer<typeof UpdateNotificationPreferencesRequest>;

/** `notification.created`, to `user:{id}` or (Owner and Admins) `org:{id}`: the app refreshes the bell and list. */
export const NotificationSignalPayload = z.object({ id: Id, kind: NotificationKind, category: NotificationCategory });
export type NotificationSignalPayload = z.infer<typeof NotificationSignalPayload>;

/**
 * Quiet hours for push (roadmap 10.2, owner decided): from 19:00 to 06:00 on the business's clock
 * nothing pushes except a new booking for the Owner and Admins; held pushes go out at 06:00 if the
 * line is still unread or open. The in-app list is never held.
 */
export const PUSH_QUIET_FROM_MINUTE = 19 * 60;
export const PUSH_QUIET_UNTIL_MINUTE = 6 * 60;

/**
 * The data a push carries for the app to open the right screen (FCM data values are strings). The
 * words are in the notification itself; data never holds names or amounts.
 */
export const PushData = z.object({
  notificationId: z.uuid(),
  kind: NotificationKind,
  category: NotificationCategory,
  linkType: NotificationLink.shape.type,
  linkId: z.string(),
});
export type PushData = z.infer<typeof PushData>;
