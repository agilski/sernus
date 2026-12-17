import { describe, expect, it } from 'vitest';
import type { PushMessage } from '../application/ports/push.ports.js';
import { LoggingPushSender, toFcm } from './push-senders.js';

const message = (high: boolean): PushMessage => ({
  token: 'tok',
  title: 'New message from Tara',
  body: 'Is 10:00 still fine?',
  data: { notificationId: '0190a000-0000-7000-8000-0000000000a1', kind: 'update', category: 'chat', linkType: 'conversation', linkId: '0190a000-0000-7000-8000-0000000000a3' },
  high,
  channel: 'chat',
  tag: 'chat:0190a000-0000-7000-8000-0000000000a3',
});

describe('push senders (10.2)', () => {
  it('an FCM request carries the words as the notification, ids as data, and the channel, tag and priority per platform', () => {
    expect(toFcm(message(true))).toEqual({
      token: 'tok',
      notification: { title: 'New message from Tara', body: 'Is 10:00 still fine?' },
      data: message(true).data,
      android: { priority: 'high', collapseKey: 'chat:0190a000-0000-7000-8000-0000000000a3', notification: { channelId: 'chat', tag: 'chat:0190a000-0000-7000-8000-0000000000a3' } },
      apns: { headers: { 'apns-priority': '10', 'apns-collapse-id': 'chat:0190a000-0000-7000-8000-0000000000a3' }, payload: { aps: { sound: 'default', threadId: 'chat:0190a000-0000-7000-8000-0000000000a3' } } },
    });
    expect(toFcm(message(false))).toMatchObject({ android: { priority: 'normal' }, apns: { headers: { 'apns-priority': '5' } } });
  });

  it('without FCM credentials pushes are only logged, and count as sent', async () => {
    expect(await new LoggingPushSender().send([message(false), message(true)])).toEqual(['sent', 'sent']);
  });
});
