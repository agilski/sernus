import { InjectQueue } from '@nestjs/bullmq';
import { Injectable, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Queue } from 'bullmq';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import type { Env } from '../../../config/env.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { QueueName } from '../queues/queue-names.js';
import { OutboxHandlers } from './outbox-handlers.js';
import { jobsForEvent, type OutboxRow } from './outbox-jobs.js';

const BATCH_SIZE = 100;

/**
 * Worker only. Moves committed events from `outbox_events` onto the outbox queue: locks a batch
 * of unpublished rows (SKIP LOCKED, so several workers never take the same row), adds one job
 * per subscribed handler, then marks the rows published in the same transaction. If adding the
 * jobs fails, nothing is marked and the next poll tries again.
 */
@Injectable()
export class OutboxRelay implements OnApplicationBootstrap, OnApplicationShutdown {
  #timer: NodeJS.Timeout | undefined;
  #running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly handlers: OutboxHandlers,
    @InjectQueue(QueueName.Outbox) private readonly queue: Queue,
    private readonly config: ConfigService<Env, true>,
    @InjectPinoLogger(OutboxRelay.name) private readonly logger: PinoLogger,
  ) {}

  onApplicationBootstrap(): void {
    const intervalMs = this.config.get('OUTBOX_POLL_INTERVAL_MS', { infer: true });
    if (intervalMs > 0) this.#timer = setInterval(() => void this.poll(), intervalMs);
  }

  onApplicationShutdown(): void {
    clearInterval(this.#timer);
  }

  /** Publishes one batch; returns how many events it published. */
  async publishPending(): Promise<number> {
    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<OutboxRow[]>`
        SELECT id, type, payload, occurred_at AS "occurredAt", request_id AS "requestId"
        FROM platform.outbox_events
        WHERE published_at IS NULL
        ORDER BY occurred_at, id
        LIMIT ${BATCH_SIZE}
        FOR UPDATE SKIP LOCKED`;
      if (rows.length === 0) return 0;

      const jobs = rows.flatMap((row) => jobsForEvent(row, this.handlers.namesFor(row.type)));
      if (jobs.length > 0) await this.queue.addBulk(jobs);
      const ids = rows.map((row) => row.id);
      await tx.$executeRaw`UPDATE platform.outbox_events SET published_at = now() WHERE id = ANY(${ids}::uuid[])`;

      this.logger.info({ event: 'outbox.published', events: rows.length, jobs: jobs.length }, 'Outbox events published');
      return rows.length;
    });
  }

  /** Age of the oldest unpublished event in ms (0 when none): the outbox lag metric and alert. */
  async oldestUnpublishedAgeMs(): Promise<number> {
    const [row] = await this.prisma.$queryRaw<{ ageMs: number | null }[]>`
      SELECT (EXTRACT(EPOCH FROM (now() - min(occurred_at))) * 1000)::float8 AS "ageMs"
      FROM platform.outbox_events
      WHERE published_at IS NULL`;
    return Math.max(0, Math.round(row?.ageMs ?? 0));
  }

  private async poll(): Promise<void> {
    if (this.#running) return;
    this.#running = true;
    try {
      while ((await this.publishPending()) === BATCH_SIZE) {
        // A full batch means more may be waiting.
      }
    } catch (err) {
      this.logger.error({ err, event: 'outbox.publish_failed' }, 'Outbox publish failed; retrying on the next poll');
    } finally {
      this.#running = false;
    }
  }
}
