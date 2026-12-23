import type { Locale, NotificationCategory, NotificationChannel, NotificationTab } from '@sernus/contracts';
import type {
  NewNotification,
  NotificationFacts,
  NotificationRow,
  NotificationSignal,
  NotificationStore,
  Reader,
  UpdatesPage,
} from '../../src/modules/notifications/application/ports/notification.ports.js';
import type { PushAudience, PushDevice, PushJob, PushMessage, PushMetrics, PushOutcome, PushQueue, PushSender } from '../../src/modules/notifications/application/ports/push.ports.js';
import { recipientKey, type BookingFacts } from '../../src/modules/notifications/domain/notification-rules.js';

const after = (a: { createdAt: Date; id: string }, b: { at: Date; id: string }) => a.createdAt.getTime() < b.at.getTime() || (a.createdAt.getTime() === b.at.getTime() && a.id < b.id);
const newestFirst = (a: NotificationRow, b: NotificationRow) => b.createdAt.getTime() - a.createdAt.getTime() || (b.id < a.id ? -1 : 1);

/** Same rules as the Prisma store: once per event, recipient and type; resolved keys stay resolved; chat refreshes. */
export class InMemoryNotifications implements NotificationStore {
  rows: NotificationRow[] = [];
  dedupe = new Set<string>();
  resolvedKeys = new Set<string>();
  reads = new Map<string, Date>(); // `${id}:${userId}`
  visits = new Map<string, Date>(); // `${userId}:${tab}`
  prefs = new Map<string, Partial<Record<NotificationChannel, boolean>>>();

  async add(items: readonly NewNotification[]) {
    const stored: NotificationRow[] = [];
    for (const { id, eventId, at, planned: p } of items) {
      const rk = recipientKey(p.recipient);
      const dedupe = `${eventId}:${rk}:${p.type}`;
      if (this.dedupe.has(dedupe)) continue;
      const open = p.key ? this.rows.find((r) => r.recipientKey === rk && r.key === p.key && r.resolvedAt === null) : undefined;
      if (p.kind === 'action' && p.key && (this.resolvedKeys.has(p.key) || open)) continue;
      this.dedupe.add(dedupe);
      if (p.collapse && open) {
        open.createdAt = at;
        open.facts = p.facts;
        open.actorUserId = p.actorUserId ?? null;
        for (const k of this.reads.keys()) if (k.startsWith(`${open.id}:`)) this.reads.delete(k);
        stored.push({ ...open });
        continue;
      }
      const row: NotificationRow = {
        id,
        recipientKey: rk,
        orgId: p.orgId,
        kind: p.kind,
        type: p.type,
        category: p.category,
        tone: p.tone,
        link: p.link,
        facts: p.facts,
        key: p.key,
        actorUserId: p.actorUserId ?? null,
        createdAt: at,
        resolvedAt: null,
        readAt: null,
      };
      this.rows.push(row);
      stored.push({ ...row });
    }
    return stored;
  }

  async resolve(keys: readonly string[], at: Date) {
    for (const key of keys) {
      this.resolvedKeys.add(key);
      for (const r of this.rows) if (r.kind === 'action' && r.key === key && r.resolvedAt === null) r.resolvedAt = at;
    }
  }

  private visible(reader: Reader) {
    return this.rows
      .filter(
        (r) =>
          (r.recipientKey === `u:${reader.userId}` && (reader.orgId === null || r.orgId === reader.orgId)) ||
          (reader.manager && r.recipientKey === `m:${reader.orgId}` && r.actorUserId !== reader.userId),
      )
      .map((r) => ({ ...r, readAt: this.reads.get(`${r.id}:${reader.userId}`) ?? null }));
  }

  async updates(reader: Reader, page: UpdatesPage) {
    return this.visible(reader)
      .filter((r) => r.kind === 'update' && (!page.before || after(r, page.before)))
      .sort(newestFirst)
      .slice(0, page.limit);
  }

  async openActions(reader: Reader) {
    return this.visible(reader)
      .filter((r) => r.kind === 'action' && r.resolvedAt === null)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  }

  async markRead(reader: Reader, ids: readonly string[] | 'all', at: Date) {
    for (const r of this.visible(reader)) if ((ids === 'all' || ids.includes(r.id)) && !this.reads.has(`${r.id}:${reader.userId}`)) this.reads.set(`${r.id}:${reader.userId}`, at);
  }

  async counts(reader: Reader) {
    const v = this.visible(reader);
    return { openActions: v.filter((r) => r.kind === 'action' && r.resolvedAt === null).length, unreadUpdates: v.filter((r) => r.kind === 'update' && r.readAt === null).length };
  }

  async newestByCategory(reader: Reader) {
    const out = new Map<NotificationCategory, Date>();
    for (const r of this.visible(reader)) if (!out.has(r.category) || out.get(r.category)! < r.createdAt) out.set(r.category, r.createdAt);
    return out;
  }

  async tabVisits(userId: string) {
    const out = new Map<NotificationTab, Date>();
    for (const [k, at] of this.visits) if (k.startsWith(`${userId}:`)) out.set(k.slice(userId.length + 1) as NotificationTab, at);
    return out;
  }

  async visitTab(userId: string, tab: NotificationTab, at: Date) {
    this.visits.set(`${userId}:${tab}`, at);
  }

  async preferences(userId: string) {
    return { ...this.prefs.get(userId) };
  }

  async setPreferences(userId: string, changes: Partial<Record<NotificationChannel, boolean>>) {
    this.prefs.set(userId, { ...this.prefs.get(userId), ...changes });
  }

  async byIds(ids: readonly string[]) {
    return this.rows.filter((r) => ids.includes(r.id)).map((r) => ({ ...r, readAt: null }));
  }

  async openByKeys(keys: readonly string[]) {
    return this.rows.filter((r) => r.kind === 'action' && r.resolvedAt === null && r.key !== null && keys.includes(r.key)).map((r) => ({ ...r, readAt: null }));
  }

  async readBy(notificationId: string, userIds: readonly string[]) {
    return new Set(userIds.filter((u) => this.reads.has(`${notificationId}:${u}`)));
  }

  async purge(before: Date) {
    const keep = this.rows.filter((r) => r.createdAt >= before || (r.kind === 'action' && r.resolvedAt === null));
    const gone = this.rows.length - keep.length;
    this.rows = keep;
    return gone;
  }
}

/** Facts from fixed maps. */
export class FakeNotificationFacts implements NotificationFacts {
  bookings = new Map<string, BookingFacts>();
  people = new Map<string, string | null>();
  operators = new Map<string, { userId: string; name: string | null }>();
  members = new Map<string, string>(); // `${orgId}:${memberId}` → userId
  businesses = new Map<string, string | null>();
  locales = new Map<string, Locale>();

  async booking(id: string) {
    return this.bookings.get(id) ?? null;
  }
  async names(ids: readonly string[]) {
    return new Map(ids.map((id) => [id, this.people.get(id) ?? null] as const));
  }
  async operatorOf(bookingId: string) {
    return this.operators.get(bookingId) ?? null;
  }
  async memberUserId(orgId: string, memberId: string) {
    return this.members.get(`${orgId}:${memberId}`) ?? null;
  }
  async businessName(orgId: string) {
    return this.businesses.get(orgId) ?? null;
  }
  suspensions = new Map<string, string>();
  async suspensionReason(orgId: string) {
    return this.suspensions.get(orgId) ?? null;
  }
  async localeOf(userId: string) {
    return this.locales.get(userId) ?? 'en';
  }
}

export class FakeNotificationSignal implements NotificationSignal {
  sent: NotificationRow[] = [];
  created(rows: readonly NotificationRow[]) {
    this.sent.push(...rows);
  }
}

/** Same rules as the Prisma queue: once per line and event, one waiting push per line, taken once. */
export class InMemoryPushQueue implements PushQueue {
  jobs: (PushJob & { createdAt: Date; takenAt: Date | null })[] = [];

  async enqueue(jobs: readonly PushJob[], at: Date) {
    for (const job of jobs) {
      if (this.jobs.some((j) => j.notificationId === job.notificationId && (j.eventId === job.eventId || j.takenAt === null))) continue;
      this.jobs.push({ ...job, createdAt: at, takenAt: null });
    }
  }

  async claimDue(now: Date, since: Date, limit: number) {
    const due = this.jobs
      .filter((j) => j.takenAt === null && j.dueAt <= now && j.dueAt >= since)
      .sort((a, b) => a.dueAt.getTime() - b.dueAt.getTime())
      .slice(0, limit);
    for (const j of due) j.takenAt = now;
    return due.map((j) => ({ id: j.id, notificationId: j.notificationId }));
  }

  async purge(before: Date) {
    const keep = this.jobs.filter((j) => j.createdAt >= before);
    const gone = this.jobs.length - keep.length;
    this.jobs = keep;
    return gone;
  }
}

/** Devices, teams and presence from fixed maps. */
export class FakePushAudience implements PushAudience {
  devices: PushDevice[] = [];
  forgotten: string[] = [];
  managers = new Map<string, string[]>();
  teams = new Map<string, string>();
  online = new Set<string>();
  zones = new Map<string, string>();

  async devicesOf(userIds: readonly string[]) {
    return this.devices.filter((d) => userIds.includes(d.userId));
  }
  async forget(tokens: readonly string[]) {
    this.forgotten.push(...tokens);
    this.devices = this.devices.filter((d) => !tokens.includes(d.token));
  }
  async managersOf(orgId: string) {
    return this.managers.get(orgId) ?? [];
  }
  async teamOf(userId: string) {
    return this.teams.get(userId) ?? null;
  }
  async connected(sessionIds: readonly string[]) {
    return new Set(sessionIds.filter((s) => this.online.has(s)));
  }
  async timeZoneOf(orgId: string) {
    return this.zones.get(orgId) ?? 'Asia/Jakarta';
  }
}

/** Records what it was asked to send; outcomes by token (default sent). */
export class FakePushSender implements PushSender {
  sent: PushMessage[] = [];
  outcomes = new Map<string, PushOutcome>();
  async send(messages: readonly PushMessage[]) {
    this.sent.push(...messages);
    return messages.map((m) => this.outcomes.get(m.token) ?? 'sent');
  }
}

export class FakePushMetrics implements PushMetrics {
  counts = new Map<PushOutcome, number>();
  record(outcome: PushOutcome, count: number) {
    this.counts.set(outcome, (this.counts.get(outcome) ?? 0) + count);
  }
}
