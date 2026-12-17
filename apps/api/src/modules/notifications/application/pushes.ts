import { Inject, Injectable } from '@nestjs/common';
import { CATEGORY_CHANNEL, DEFAULT_CHANNELS, type PushData } from '@sernus/contracts';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { newId } from '../../../shared/domain/index.js';
import { heldUntil, highPriority, pushes } from '../domain/push-rules.js';
import { render } from '../domain/render.js';
import { NOTIFICATION_FACTS, NOTIFICATION_STORE, type NotificationFacts, type NotificationRow, type NotificationStore } from './ports/notification.ports.js';
import {
  PUSH_AUDIENCE,
  PUSH_METRICS,
  PUSH_QUEUE,
  PUSH_SENDER,
  type PushAudience,
  type PushMessage,
  type PushMetrics,
  type PushOutcome,
  type PushQueue,
  type PushSender,
} from './ports/push.ports.js';

/** A push older than this (held overnight, or a worker that was down) is no longer worth sending. */
export const PUSH_MAX_WAIT_MS = 12 * 3_600_000;
const BATCH = 200;
const FCM_CHUNK = 500;

/**
 * Push for in-app lines (roadmap 10.2). `queue` adds a push per line (held in quiet hours) and sends
 * what is due; `deliver` (also every minute) sends due pushes. Who gets one is decided when it is
 * sent: the line must still be unread (an update) or open (Needs action), the person's channel on
 * (Needs action always pushes), the device's app not connected, and a staff member still in the
 * business the line is about. At most once: a push is taken before it is sent.
 */
@Injectable()
export class Pushes {
  constructor(
    @Inject(NOTIFICATION_STORE) private readonly store: NotificationStore,
    @Inject(PUSH_QUEUE) private readonly pushQueue: PushQueue,
    @Inject(PUSH_AUDIENCE) private readonly audience: PushAudience,
    @Inject(PUSH_SENDER) private readonly sender: PushSender,
    @Inject(PUSH_METRICS) private readonly metrics: PushMetrics,
    @Inject(NOTIFICATION_FACTS) private readonly facts: NotificationFacts,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** `nudge`: a reminder pushing an open item again (it waits through quiet hours, like any reminder). */
  async queue(items: readonly { row: NotificationRow; nudge: boolean }[], eventId: string): Promise<void> {
    const wanted = items.filter((i) => pushes(i.row.type));
    if (wanted.length === 0) return;
    const at = this.clock.now();
    const zones = new Map<string, string>();
    for (const orgId of new Set(wanted.map((i) => i.row.orgId))) zones.set(orgId, await this.audience.timeZoneOf(orgId));
    const jobs = wanted.map(({ row, nudge }) => ({
      id: newId(),
      notificationId: row.id,
      eventId,
      dueAt: heldUntil({ type: row.type, at, timeZone: zones.get(row.orgId)!, nudge }) ?? at,
    }));
    await this.pushQueue.enqueue(jobs, at);
    if (jobs.some((j) => j.dueAt <= at)) await this.deliver();
  }

  /** Sends the pushes due now; how many messages went out. */
  async deliver(): Promise<number> {
    const now = this.clock.now();
    let sent = 0;
    for (;;) {
      const due = await this.pushQueue.claimDue(now, new Date(now.getTime() - PUSH_MAX_WAIT_MS), BATCH);
      if (due.length === 0) return sent;
      const rows = await this.store.byIds([...new Set(due.map((d) => d.notificationId))]);
      const messages = (await Promise.all(rows.map((row) => this.messagesFor(row)))).flat();
      sent += await this.send(messages);
      if (due.length < BATCH) return sent;
    }
  }

  private async messagesFor(row: NotificationRow): Promise<PushMessage[]> {
    if (row.kind === 'action' && row.resolvedAt !== null) return [];
    const [scope, id] = [row.recipientKey.slice(0, 1), row.recipientKey.slice(2)];
    let readers = scope === 'u' ? [id] : (await this.audience.managersOf(row.orgId)).filter((u) => u !== row.actorUserId);
    if (row.kind === 'update' && readers.length > 0) {
      const read = await this.store.readBy(row.id, readers);
      readers = readers.filter((u) => !read.has(u));
    }
    const channel = CATEGORY_CHANNEL[row.category];
    const out: PushMessage[] = [];
    const devices = await this.audience.devicesOf(readers);
    const live = await this.audience.connected(devices.map((d) => d.sessionId));
    for (const userId of readers) {
      const mine = devices.filter((d) => d.userId === userId && !live.has(d.sessionId));
      if (mine.length === 0) continue;
      if (mine[0]!.staff && (await this.audience.teamOf(userId)) !== row.orgId) continue;
      if (row.kind === 'update' && !({ ...DEFAULT_CHANNELS, ...(await this.store.preferences(userId)) })[channel]) continue;
      const { title, body } = render(row.type, row.facts, await this.facts.localeOf(userId));
      const data: PushData = { notificationId: row.id, kind: row.kind, category: row.category, linkType: row.link.type, linkId: row.link.id };
      for (const d of mine) out.push({ token: d.token, title, body, data, high: highPriority(row.type), channel, tag: row.key ?? row.id });
    }
    return out;
  }

  private async send(messages: readonly PushMessage[]): Promise<number> {
    let sent = 0;
    for (let i = 0; i < messages.length; i += FCM_CHUNK) {
      const chunk = messages.slice(i, i + FCM_CHUNK);
      const outcomes: PushOutcome[] = await this.sender.send(chunk).catch(() => chunk.map(() => 'failed' as const));
      const invalid = chunk.filter((_, j) => outcomes[j] === 'invalid_token').map((m) => m.token);
      if (invalid.length > 0) await this.audience.forget(invalid);
      for (const outcome of ['sent', 'invalid_token', 'failed'] as const) {
        const count = outcomes.filter((o) => o === outcome).length;
        if (count > 0) this.metrics.record(outcome, count);
      }
      sent += outcomes.filter((o) => o === 'sent').length;
    }
    return sent;
  }
}
