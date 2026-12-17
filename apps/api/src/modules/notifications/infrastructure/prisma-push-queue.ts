import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../shared/infrastructure/prisma/prisma.service.js';
import type { PushJob, PushQueue } from '../application/ports/push.ports.js';

/**
 * notifications.push_queue. Adding skips a push already there for the line and event, and one for a
 * line that has a push waiting (partial unique index). Taking marks rows in one statement with
 * SKIP LOCKED, so two runs never take the same push.
 */
@Injectable()
export class PrismaPushQueue implements PushQueue {
  constructor(private readonly prisma: PrismaService) {}

  async enqueue(jobs: readonly PushJob[], at: Date): Promise<void> {
    if (jobs.length === 0) return;
    await this.prisma.notificationPush.createMany({
      data: jobs.map((j) => ({ id: j.id, notificationId: j.notificationId, eventId: j.eventId, dueAt: j.dueAt, createdAt: at })),
      skipDuplicates: true,
    });
  }

  async claimDue(now: Date, since: Date, limit: number): Promise<{ id: string; notificationId: string }[]> {
    const rows = await this.prisma.$queryRaw<{ id: string; notification_id: string }[]>`
      UPDATE notifications.push_queue SET taken_at = ${now}
      WHERE id IN (
        SELECT id FROM notifications.push_queue
        WHERE taken_at IS NULL AND due_at <= ${now} AND due_at >= ${since}
        ORDER BY due_at
        LIMIT ${limit}
        FOR UPDATE SKIP LOCKED
      )
      RETURNING id, notification_id`;
    return rows.map((r) => ({ id: r.id, notificationId: r.notification_id }));
  }

  async purge(before: Date): Promise<number> {
    return (await this.prisma.notificationPush.deleteMany({ where: { createdAt: { lt: before } } })).count;
  }
}
