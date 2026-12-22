import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import type { Job, Queue } from 'bullmq';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { QueueName } from '../../../shared/infrastructure/queues/queue-names.js';
import { requestIdOfJob, runInJobContext, withJobContext, type WithJobContext } from '../../../shared/infrastructure/queues/job-context.js';
import { RunSupportTimerUseCase } from '../application/admin-reports.js';
import type { SupportTimerJob, SupportTimerQueue } from '../application/ports/support.ports.js';

/** `refund-request-reminder_<id>_<n>`, `refund-request-due_<id>`: adding again adds nothing (BullMQ refuses `:` in ids). */
export const supportTimerJobId = (job: SupportTimerJob): string =>
  job.kind === 'refund-request-reminder' ? `refund-request-reminder_${job.refundRequestId}_${job.n}` : `refund-request-due_${job.refundRequestId}`;

@Injectable()
export class BullSupportTimerQueue implements SupportTimerQueue {
  constructor(@InjectQueue(QueueName.SupportTimers) private readonly queue: Queue) {}

  async add(job: SupportTimerJob, at: Date): Promise<void> {
    await this.queue.add(job.kind, withJobContext(job), {
      jobId: supportTimerJobId(job),
      delay: Math.max(0, at.getTime() - Date.now()),
      attempts: 5,
      backoff: { type: 'exponential', delay: 5_000 },
      removeOnComplete: true,
      removeOnFail: { age: 7 * 24 * 3600 },
    });
  }

  async remove(job: SupportTimerJob): Promise<void> {
    // A waiting or delayed job goes; a running or finished one is left (it re-checks).
    await this.queue.remove(supportTimerJobId(job));
  }
}

/** Worker only (SupportWorkerModule). Each job re-checks, so a stale one does nothing. */
@Processor(QueueName.SupportTimers)
export class SupportTimersProcessor extends WorkerHost {
  constructor(
    private readonly run: RunSupportTimerUseCase,
    @InjectPinoLogger(SupportTimersProcessor.name) private readonly logger: PinoLogger,
  ) {
    super();
  }

  async process(job: Job<WithJobContext<SupportTimerJob>>): Promise<void> {
    const requestId = requestIdOfJob(job);
    const data = job.data;
    await this.logger.runInContext(
      () =>
        runInJobContext(job, async () => {
          const done = await this.run.execute(data);
          const name = data.kind === 'refund-request-reminder' ? 'refund_request_reminder' : 'refund_request_missed';
          this.logger.info({ refundRequestId: data.refundRequestId, ...(data.kind === 'refund-request-reminder' ? { n: data.n } : {}), event: `support.${name}${done ? '' : '_skipped'}` }, done ? 'Refund request timer raised' : 'Refund request timer had nothing to do');
        }),
      { bindings: requestId ? { requestId } : {} },
    );
  }
}
