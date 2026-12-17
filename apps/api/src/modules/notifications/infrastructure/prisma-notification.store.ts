import { Injectable } from '@nestjs/common';
import type { NotificationCategory, NotificationChannel, NotificationKind, NotificationLink, NotificationTab, NotificationTone } from '@sernus/contracts';
import type { Prisma } from '../../../generated/prisma/client.js';
import { PrismaTransactions } from '../../../shared/infrastructure/prisma/prisma-transactions.js';
import { recipientKey, type Facts, type NotificationType } from '../domain/notification-rules.js';
import type { NewNotification, NotificationRow, NotificationStore, Reader, UpdatesPage } from '../application/ports/notification.ports.js';

type Row = Prisma.NotificationGetPayload<{ include: { reads: true } }>;

const toRow = (r: Row): NotificationRow => ({
  id: r.id,
  recipientKey: r.recipientKey,
  orgId: r.orgId,
  kind: r.kind as NotificationKind,
  type: r.type as NotificationType,
  category: r.category as NotificationCategory,
  tone: r.tone as NotificationTone,
  link: { type: r.linkType as NotificationLink['type'], id: r.linkId },
  facts: r.facts as Facts,
  key: r.key,
  actorUserId: r.actorUserId,
  createdAt: r.createdAt,
  resolvedAt: r.resolvedAt,
  readAt: r.reads[0]?.readAt ?? null,
});

/** The lines this reader may see: their own (staff: of this business), and its shared ones they didn't cause. */
const visible = (reader: Reader): Prisma.NotificationWhereInput => ({
  OR: [
    { recipientKey: `u:${reader.userId}`, ...(reader.orgId ? { orgId: reader.orgId } : {}) },
    ...(reader.manager && reader.orgId ? [{ recipientKey: `m:${reader.orgId}`, OR: [{ actorUserId: null }, { actorUserId: { not: reader.userId } }] }] : []),
  ],
});

const readsOf = (reader: Reader) => ({ reads: { where: { userId: reader.userId } } });

/** notifications.*: lines, per-person reads, deliveries, resolved keys, tab visits and preferences. */
@Injectable()
export class PrismaNotificationStore implements NotificationStore {
  constructor(private readonly tx: PrismaTransactions) {}

  async add(items: readonly NewNotification[]) {
    const stored: NotificationRow[] = [];
    for (const item of items) {
      const row = await this.tx.run(() => this.addOne(item));
      if (row) stored.push(row);
    }
    return stored;
  }

  private async addOne({ id, eventId, at, planned: p }: NewNotification): Promise<NotificationRow | null> {
    const db = this.tx.client;
    const rk = recipientKey(p.recipient);
    const { count } = await db.notificationDelivery.createMany({ data: [{ dedupeKey: `${eventId}:${rk}:${p.type}`, createdAt: at }], skipDuplicates: true });
    if (count === 0) return null;
    if (p.kind === 'action' && p.key && (await db.resolvedNotificationKey.findUnique({ where: { key: p.key } }))) return null;
    if (p.collapse && p.key) {
      const open = await db.notification.findFirst({ where: { recipientKey: rk, key: p.key, resolvedAt: null } });
      if (open) {
        await db.notificationRead.deleteMany({ where: { notificationId: open.id } });
        const refreshed = await db.notification.update({
          where: { id: open.id },
          data: { createdAt: at, facts: p.facts as Prisma.InputJsonValue, actorUserId: p.actorUserId ?? null },
          include: { reads: true },
        });
        return toRow(refreshed);
      }
    }
    const data = {
      id,
      recipientKey: rk,
      orgId: p.orgId,
      kind: p.kind,
      type: p.type,
      category: p.category,
      tone: p.tone,
      linkType: p.link.type,
      linkId: p.link.id,
      facts: p.facts as Prisma.InputJsonValue,
      key: p.key,
      actorUserId: p.actorUserId ?? null,
      createdAt: at,
    };
    // An open twin (same key and recipient) wins: the partial unique index skips this one.
    const created = await db.notification.createMany({ data: [data], skipDuplicates: true });
    if (created.count === 0) return null;
    // The work may have been done while this was being written: then it opens already resolved.
    if (p.kind === 'action' && p.key) {
      const done = await db.resolvedNotificationKey.findUnique({ where: { key: p.key } });
      if (done) {
        await db.notification.update({ where: { id }, data: { resolvedAt: done.resolvedAt } });
        return null;
      }
    }
    return toRow({ ...data, facts: data.facts as Prisma.JsonValue, resolvedAt: null, reads: [] });
  }

  async resolve(keys: readonly string[], at: Date) {
    if (keys.length === 0) return;
    await this.tx.run(async () => {
      await this.tx.client.resolvedNotificationKey.createMany({ data: keys.map((key) => ({ key, resolvedAt: at })), skipDuplicates: true });
      await this.tx.client.notification.updateMany({ where: { kind: 'action', key: { in: [...keys] }, resolvedAt: null }, data: { resolvedAt: at } });
    });
  }

  async updates(reader: Reader, page: UpdatesPage) {
    const before = page.before;
    const rows = await this.tx.client.notification.findMany({
      where: {
        AND: [
          visible(reader),
          { kind: 'update' },
          ...(before ? [{ OR: [{ createdAt: { lt: before.at } }, { createdAt: before.at, id: { lt: before.id } }] }] : []),
        ],
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: page.limit,
      include: readsOf(reader),
    });
    return rows.map(toRow);
  }

  async openActions(reader: Reader) {
    const rows = await this.tx.client.notification.findMany({
      where: { AND: [visible(reader), { kind: 'action', resolvedAt: null }] },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      include: readsOf(reader),
    });
    return rows.map(toRow);
  }

  async markRead(reader: Reader, ids: readonly string[] | 'all', at: Date) {
    const rows = await this.tx.client.notification.findMany({
      where: { AND: [visible(reader), ids === 'all' ? {} : { id: { in: [...ids] } }, { reads: { none: { userId: reader.userId } } }] },
      select: { id: true },
    });
    if (rows.length === 0) return;
    await this.tx.client.notificationRead.createMany({ data: rows.map((r) => ({ notificationId: r.id, userId: reader.userId, readAt: at })), skipDuplicates: true });
  }

  async counts(reader: Reader) {
    const [openActions, unreadUpdates] = await Promise.all([
      this.tx.client.notification.count({ where: { AND: [visible(reader), { kind: 'action', resolvedAt: null }] } }),
      this.tx.client.notification.count({ where: { AND: [visible(reader), { kind: 'update', reads: { none: { userId: reader.userId } } }] } }),
    ]);
    return { openActions, unreadUpdates };
  }

  async newestByCategory(reader: Reader) {
    const groups = await this.tx.client.notification.groupBy({ by: ['category'], where: visible(reader), _max: { createdAt: true } });
    return new Map(groups.flatMap((g) => (g._max.createdAt ? [[g.category as NotificationCategory, g._max.createdAt] as const] : [])));
  }

  async tabVisits(userId: string) {
    const rows = await this.tx.client.notificationTabVisit.findMany({ where: { userId } });
    return new Map(rows.map((r) => [r.tab as NotificationTab, r.seenAt] as const));
  }

  async visitTab(userId: string, tab: NotificationTab, at: Date) {
    await this.tx.client.notificationTabVisit.upsert({ where: { userId_tab: { userId, tab } }, create: { userId, tab, seenAt: at }, update: { seenAt: at } });
  }

  async preferences(userId: string) {
    const rows = await this.tx.client.notificationPreference.findMany({ where: { userId } });
    return Object.fromEntries(rows.map((r) => [r.channel, r.enabled])) as Partial<Record<NotificationChannel, boolean>>;
  }

  async setPreferences(userId: string, changes: Partial<Record<NotificationChannel, boolean>>) {
    await this.tx.run(async () => {
      for (const [channel, enabled] of Object.entries(changes)) {
        if (enabled === undefined) continue;
        await this.tx.client.notificationPreference.upsert({ where: { userId_channel: { userId, channel } }, create: { userId, channel, enabled }, update: { enabled } });
      }
    });
  }

  async byIds(ids: readonly string[]) {
    if (ids.length === 0) return [];
    const rows = await this.tx.client.notification.findMany({ where: { id: { in: [...ids] } } });
    return rows.map((r) => toRow({ ...r, reads: [] }));
  }

  async openByKeys(keys: readonly string[]) {
    if (keys.length === 0) return [];
    const rows = await this.tx.client.notification.findMany({ where: { kind: 'action', resolvedAt: null, key: { in: [...keys] } } });
    return rows.map((r) => toRow({ ...r, reads: [] }));
  }

  async readBy(notificationId: string, userIds: readonly string[]) {
    if (userIds.length === 0) return new Set<string>();
    const reads = await this.tx.client.notificationRead.findMany({ where: { notificationId, userId: { in: [...userIds] } }, select: { userId: true } });
    return new Set(reads.map((r) => r.userId));
  }

  async purge(before: Date) {
    const { count } = await this.tx.client.notification.deleteMany({ where: { createdAt: { lt: before }, OR: [{ kind: 'update' }, { resolvedAt: { not: null } }] } });
    await this.tx.client.notificationDelivery.deleteMany({ where: { createdAt: { lt: before } } });
    await this.tx.client.resolvedNotificationKey.deleteMany({ where: { resolvedAt: { lt: before } } });
    return count;
  }
}
