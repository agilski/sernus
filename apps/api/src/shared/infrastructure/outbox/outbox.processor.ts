import { Processor, WorkerHost } from '@nestjs/bullmq';
import type { Job } from 'bullmq';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { QueueName } from '../queues/queue-names.js';
import { requestIdOfJob, runInJobContext } from '../queues/job-context.js';
import { OutboxHandlers } from './outbox-handlers.js';
import type { OutboxJobData } from './outbox-jobs.js';

/** Worker only. Runs one handler for one event, in the request context that raised the event. */
@Processor(QueueName.Outbox)
export class OutboxProcessor extends WorkerHost {
  constructor(
    private readonly handlers: OutboxHandlers,
    @InjectPinoLogger(OutboxProcessor.name) private readonly logger: PinoLogger,
  ) {
    super();
  }

  async process(job: Job<OutboxJobData>): Promise<void> {
    const { eventId, type, handler: name, payload, occurredAt } = job.data;
    const handler = this.handlers.get(type, name);
    const ids = { eventId, eventType: type, handler: name, attempt: job.attemptsMade + 1 };
    const requestId = requestIdOfJob(job);

    await this.logger.runInContext(
      () =>
        runInJobContext(job, async () => {
          if (!handler) {
            // The handler was renamed or removed after the event was published.
            this.logger.warn({ ...ids, event: 'outbox.handler_missing' }, 'No handler for outbox job; skipped');
            return;
          }
          const started = Date.now();
          try {
            await handler({ eventId, type, payload, occurredAt });
            this.logger.info({ ...ids, event: 'outbox.handled', durationMs: Date.now() - started }, 'Outbox event handled');
          } catch (err) {
            this.logger.warn({ ...ids, err, event: 'outbox.handler_failed' }, 'Outbox handler failed; BullMQ retries it');
            throw err;
          }
        }),
      { bindings: requestId ? { requestId } : {} },
    );
  }
}
