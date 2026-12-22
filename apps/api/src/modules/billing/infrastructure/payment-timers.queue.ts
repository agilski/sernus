import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import type { Job, Queue } from 'bullmq';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { QueueName } from '../../../shared/infrastructure/queues/queue-names.js';
import { requestIdOfJob, runInJobContext, withJobContext, type WithJobContext } from '../../../shared/infrastructure/queues/job-context.js';
import { RunPaymentTimerUseCase } from '../application/payment-timers.js';
import type { PaymentTimerJob, PaymentTimerQueue } from '../application/ports/billing.ports.js';

/**
 * Job ids make adding idempotent (an outbox retry adds nothing new): `pay-reminder_<invoice id>_<round start ms>_<n>`,
 * `confirm-reminder_<payment id>_<n>`, `refund-reminder_<refund id>_<n>` (12.5). BullMQ refuses `:` in custom ids.
 */
export const paymentTimerJobId = (job: PaymentTimerJob): string =>
  job.kind === 'customer-reminder'
    ? `pay-reminder_${job.invoiceId}_${Date.parse(job.from)}_${job.n}`
    : job.kind === 'provider-reminder'
      ? `confirm-reminder_${job.paymentId}_${job.n}`
      : `refund-reminder_${job.refundId}_${job.n}`;

@Injectable()
export class BullPaymentTimerQueue implements PaymentTimerQueue {
  constructor(@InjectQueue(QueueName.PaymentTimers) private readonly queue: Queue) {}

  async add(job: PaymentTimerJob, at: Date): Promise<void> {
    await this.queue.add(job.kind, withJobContext(job), {
      jobId: paymentTimerJobId(job),
      delay: Math.max(0, at.getTime() - Date.now()),
      attempts: 5,
      backoff: { type: 'exponential', delay: 5_000 },
      removeOnComplete: true,
      removeOnFail: { age: 7 * 24 * 3600 },
    });
  }

  async remove(job: PaymentTimerJob): Promise<void> {
    // Removes a waiting or delayed job; a running or finished one is left (it re-checks).
    await this.queue.remove(paymentTimerJobId(job));
  }
}

/** Worker only (BillingWorkerModule). Each job re-checks, so a stale one does nothing. */
@Processor(QueueName.PaymentTimers)
export class PaymentTimersProcessor extends WorkerHost {
  constructor(
    private readonly run: RunPaymentTimerUseCase,
    @InjectPinoLogger(PaymentTimersProcessor.name) private readonly logger: PinoLogger,
  ) {
    super();
  }

  async process(job: Job<WithJobContext<PaymentTimerJob>>): Promise<void> {
    const requestId = requestIdOfJob(job);
    const data = job.data;
    const ids = data.kind === 'customer-reminder' ? { bookingId: data.bookingId, invoiceId: data.invoiceId } : data.kind === 'provider-reminder' ? { paymentId: data.paymentId } : { refundId: data.refundId };
    await this.logger.runInContext(
      () =>
        runInJobContext(job, async () => {
          const sent = await this.run.execute(data);
          const name = data.kind === 'customer-reminder' ? 'pay_reminder' : data.kind === 'provider-reminder' ? 'confirm_reminder' : 'refund_reminder';
          const event = `billing.${name}${sent ? '' : '_skipped'}`;
          this.logger.info({ ...ids, n: data.n, event }, sent ? 'Payment reminder raised' : 'Payment reminder had nothing to do');
        }),
      { bindings: requestId ? { requestId } : {} },
    );
  }
}
