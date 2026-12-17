import { describe, expect, it } from 'vitest';
import {
  CATEGORY_CHANNEL,
  CATEGORY_TAB,
  DEFAULT_CHANNELS,
  MarkNotificationsReadRequest,
  NotificationListQuery,
  NotificationPreferences,
  NotificationSignalPayload,
  NotificationView,
  PUSH_QUIET_FROM_MINUTE,
  PUSH_QUIET_UNTIL_MINUTE,
  PushData,
  UpdateNotificationPreferencesRequest,
} from './notifications.js';

const id = '01936a7e-0000-7000-8000-000000000001';

describe('notification contracts (roadmap 10.1)', () => {
  it('a notification carries its words, topic, tone and where it leads', () => {
    const view = NotificationView.parse({
      id,
      kind: 'action',
      category: 'booking',
      tone: 'action',
      title: 'New booking to accept',
      body: 'Tara booked AC cleaning for Sat 21 Nov, 10:00.',
      link: { type: 'booking', id },
      createdAt: '2026-12-17T03:00:00.000Z',
      readAt: null,
      resolvedAt: null,
    });
    expect(view.link).toEqual({ type: 'booking', id });
  });

  it('mark read takes some ids or all, never both or neither', () => {
    expect(MarkNotificationsReadRequest.parse({ ids: [id] })).toEqual({ ids: [id] });
    expect(MarkNotificationsReadRequest.parse({ all: true })).toEqual({ all: true });
    expect(() => MarkNotificationsReadRequest.parse({})).toThrow();
    expect(() => MarkNotificationsReadRequest.parse({ ids: [] })).toThrow();
    expect(() => MarkNotificationsReadRequest.parse({ ids: [id], all: true })).toThrow();
  });

  it('pages with an opaque cursor', () => {
    expect(NotificationListQuery.parse({})).toEqual({});
    expect(NotificationListQuery.parse({ cursor: 'abc' })).toEqual({ cursor: 'abc' });
    expect(() => NotificationListQuery.parse({ cursor: '' })).toThrow();
  });

  it('every topic lights one tab and belongs to one push channel', () => {
    expect(CATEGORY_TAB.provider).toMatchObject({ booking: 'bookings', payment: 'bookings', job: 'jobs', photos: 'jobs', quote: 'quotes', chat: 'chat', team: 'team' });
    expect(CATEGORY_TAB.customer).toMatchObject({ booking: 'bookings', job: 'bookings', payment: 'bookings', chat: 'chat' });
    expect(CATEGORY_CHANNEL).toMatchObject({ booking: 'bookings_quotes', quote: 'bookings_quotes', job: 'bookings_quotes', photos: 'bookings_quotes', payment: 'payments', chat: 'chat', team: 'team' });
  });

  it('channels start on except news; an update names only the channels it changes', () => {
    expect(DEFAULT_CHANNELS).toEqual({ bookings_quotes: true, payments: true, chat: true, team: true, news: false });
    expect(NotificationPreferences.parse({ channels: DEFAULT_CHANNELS }).channels.news).toBe(false);
    expect(UpdateNotificationPreferencesRequest.parse({ channels: { news: true } })).toEqual({ channels: { news: true } });
    expect(() => UpdateNotificationPreferencesRequest.parse({ channels: {} })).toThrow();
    expect(() => UpdateNotificationPreferencesRequest.parse({ channels: { sms: true } })).toThrow();
  });

  it('the socket signal carries ids and the topic only', () => {
    expect(NotificationSignalPayload.parse({ id, kind: 'update', category: 'chat', title: 'x' })).toEqual({ id, kind: 'update', category: 'chat' });
  });

  it('quiet hours run from 19:00 to 06:00 on the business’s clock', () => {
    expect([PUSH_QUIET_FROM_MINUTE, PUSH_QUIET_UNTIL_MINUTE]).toEqual([19 * 60, 6 * 60]);
  });

  it('a push carries the line’s id, topic and link as strings (FCM data), never its words', () => {
    const data = { notificationId: id, kind: 'action', category: 'booking', linkType: 'booking', linkId: id };
    expect(PushData.parse(data)).toEqual(data);
    expect(() => PushData.parse({ ...data, linkType: 'payment' })).toThrow();
    expect(PushData.parse({ ...data, title: 'x' })).toEqual(data);
  });
});
