import { Logger } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { cert, deleteApp, initializeApp, type App } from 'firebase-admin/app';
import { getMessaging, type Message, type Messaging } from 'firebase-admin/messaging';
import type { Env } from '../../../config/env.js';
import type { PushMessage, PushOutcome, PushSender } from '../application/ports/push.ports.js';

/** FCM error codes that mean the token is dead (app removed, token rotated): forget it. */
const DEAD_TOKEN = new Set(['messaging/registration-token-not-registered', 'messaging/invalid-registration-token']);

/** The FCM request for one push: words in the notification, ids in data, channel and tag for the device. */
export const toFcm = (m: PushMessage): Message => ({
  token: m.token,
  notification: { title: m.title, body: m.body },
  data: { ...m.data },
  android: { priority: m.high ? 'high' : 'normal', collapseKey: m.tag, notification: { channelId: m.channel, tag: m.tag } },
  apns: { headers: { 'apns-priority': m.high ? '10' : '5', 'apns-collapse-id': m.tag.slice(0, 64) }, payload: { aps: { sound: 'default', threadId: m.tag } } },
});

/** Firebase Cloud Messaging through firebase-admin (Android, and iOS through APNs). */
export class FcmPushSender implements PushSender {
  readonly #app: App;
  readonly #messaging: Messaging;

  constructor(serviceAccountJson: string) {
    this.#app = initializeApp({ credential: cert(JSON.parse(serviceAccountJson) as Record<string, string>) }, 'sernus-push');
    this.#messaging = getMessaging(this.#app);
  }

  async send(messages: readonly PushMessage[]): Promise<PushOutcome[]> {
    if (messages.length === 0) return [];
    const result = await this.#messaging.sendEach(messages.map(toFcm));
    return result.responses.map((r) => (r.success ? 'sent' : DEAD_TOKEN.has(r.error?.code ?? '') ? 'invalid_token' : 'failed'));
  }

  async onApplicationShutdown(): Promise<void> {
    await deleteApp(this.#app).catch(() => undefined);
  }
}

/** Until FIREBASE_SERVICE_ACCOUNT_B64 is set: logs each push (ids and topic only, never the token or words). */
export class LoggingPushSender implements PushSender {
  readonly #logger = new Logger('Push');

  async send(messages: readonly PushMessage[]): Promise<PushOutcome[]> {
    for (const m of messages) {
      this.#logger.log({ event: 'push.logged', notificationId: m.data.notificationId, category: m.data.category, high: m.high }, 'Push not sent: FCM is not configured');
    }
    return messages.map(() => 'sent');
  }
}

/** FCM when its service account is configured (base64 of the JSON key), else the logging sender. */
export const createPushSender = (config: ConfigService<Env, true>): PushSender => {
  const b64 = config.get('FIREBASE_SERVICE_ACCOUNT_B64', { infer: true });
  return b64 ? new FcmPushSender(Buffer.from(b64, 'base64').toString('utf8')) : new LoggingPushSender();
};
