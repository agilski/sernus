import type { NotificationChannel, PushData } from '@sernus/contracts';

/** A push waiting to go out: a line (or, for a reminder, an open item) and when it may be sent. */
export interface PushJob {
  id: string;
  notificationId: string;
  /** The event that asked for it: one push per line and event, so a redelivery adds none. */
  eventId: string;
  dueAt: Date;
}

/** Pushes to send (notifications.push_queue). At most once: a push is taken before it is sent. */
export interface PushQueue {
  /**
   * Adds these, skipping one already added for the same line and event, and one for a line that
   * already has a push waiting (a held chat line pushes once in the morning, not per message).
   */
  enqueue(jobs: readonly PushJob[], at: Date): Promise<void>;
  /** Takes the pushes due by `now` and not older than `since`, oldest first, so no other run sends them. */
  claimDue(now: Date, since: Date, limit: number): Promise<{ id: string; notificationId: string }[]>;
  /** Deletes pushes made before `before` (sent or never sent). */
  purge(before: Date): Promise<number>;
}

export const PUSH_QUEUE = Symbol('PushQueue');

export interface PushDevice {
  userId: string;
  sessionId: string;
  token: string;
  /** A provider staff account (else a customer). */
  staff: boolean;
}

/** Who a push reaches, asked of identity (devices), providers (teams) and the socket gateway (presence). */
export interface PushAudience {
  /** Logged-in devices with a push token. */
  devicesOf(userIds: readonly string[]): Promise<PushDevice[]>;
  /** Tokens FCM said are no longer valid. */
  forget(tokens: readonly string[]): Promise<void>;
  /** The accounts of the business's active Owner and Admins. */
  managersOf(orgId: string): Promise<string[]>;
  /** The business a staff account is an active member of, else null. */
  teamOf(userId: string): Promise<string | null>;
  /** Sessions with an app connected right now (they see it live). */
  connected(sessionIds: readonly string[]): Promise<Set<string>>;
  timeZoneOf(orgId: string): Promise<string>;
}

export const PUSH_AUDIENCE = Symbol('PushAudience');

export interface PushMessage {
  token: string;
  title: string;
  body: string;
  data: PushData;
  /** High priority: a new booking, a new job, chat. */
  high: boolean;
  /** The Android notification channel (the user's switches; Needs action uses its topic's). */
  channel: NotificationChannel;
  /** Replaces an earlier push with the same tag on the device (one per chat, one per item). */
  tag: string;
}

export type PushOutcome = 'sent' | 'invalid_token' | 'failed';

/** FCM (firebase-admin), or a log-only sender until its credentials are set. */
export interface PushSender {
  /** One outcome per message, in order. Never throws for a single bad message. */
  send(messages: readonly PushMessage[]): Promise<PushOutcome[]>;
}

export const PUSH_SENDER = Symbol('PushSender');

/** `sernus.push.sends` by outcome (the Push failures alert). */
export interface PushMetrics {
  record(outcome: PushOutcome, count: number): void;
}

export const PUSH_METRICS = Symbol('PushMetrics');
