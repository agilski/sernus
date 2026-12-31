import type { NotificationView } from '@sernus/contracts';

/** A customer's notification line (C05), built per test. */
export const aNotification = (over: Partial<NotificationView> = {}): NotificationView => ({
  id: '0190a000-0000-7000-8000-0000000000f1',
  kind: 'update',
  category: 'chat',
  tone: 'info',
  title: 'New message from AC Teknik Jaya',
  body: '“Rudi will be there at 14:00. See you!”',
  link: { type: 'conversation', id: '0190a000-0000-7000-8000-0000000000aa' },
  createdAt: '2026-11-14T03:28:00.000Z',
  readAt: null,
  resolvedAt: null,
  ...over,
});
