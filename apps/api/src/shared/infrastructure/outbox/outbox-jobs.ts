import type { JobsOptions } from 'bullmq';
import type { JobContext } from '../queues/job-context.js';
import type { OutboxEventMessage } from './outbox-handlers.js';

/** An `outbox_events` row, as the relay reads it. */
export interface OutboxRow {
  id: string;
  type: string;
  payload: unknown;
  occurredAt: Date;
  requestId: string | null;
}

export interface OutboxJobData extends OutboxEventMessage {
  handler: string;
  _ctx: JobContext;
}

export interface OutboxJob {
  name: string;
  data: OutboxJobData;
  opts: JobsOptions;
}

/**
 * One job per handler, so a failing reaction retries on its own without re-running the others.
 * The job id `<eventId>_<handler>` lets BullMQ drop a duplicate if the relay publishes twice.
 */
export const jobsForEvent = (row: OutboxRow, handlerNames: readonly string[]): OutboxJob[] =>
  handlerNames.map((handler) => ({
    name: row.type,
    data: {
      eventId: row.id,
      type: row.type,
      handler,
      payload: row.payload,
      occurredAt: row.occurredAt.toISOString(),
      _ctx: row.requestId ? { requestId: row.requestId } : {},
    },
    opts: {
      jobId: `${row.id}_${handler}`, // BullMQ refuses ":" in custom ids
      attempts: 5,
      backoff: { type: 'exponential', delay: 1000 },
    },
  }));
