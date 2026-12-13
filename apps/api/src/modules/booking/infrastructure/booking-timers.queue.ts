import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import type { Job, Queue } from 'bullmq';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { QueueName } from '../../../shared/infrastructure/queues/queue-names.js';
import { requestIdOfJob, runInJobContext, withJobContext, type WithJobContext } from '../../../shared/infrastructure/queues/job-context.js';
import { AutoCancelBookingUseCase, RemindPendingBookingUseCase } from '../application/booking-timers.use-case.js';
import type { BookingTimerKind, BookingTimerQueue } from '../application/ports/booking-timers.port.js';

type TimerJobData = WithJobContext<{ bookingId: string }>;

/**
 * Job ids make adding idempotent (an outbox retry adds nothing new): `auto-cancel_<id>` once per
 * booking, `reminder_<id>_<epoch ms>` per reminder. BullMQ refuses `:` in custom ids.
 */
export const timerJobId = (kind: BookingTimerKind, bookingId: string, at: Date): string =>
  kind === 'auto-cancel' ? `auto-cancel_${bookingId}` : `reminder_${bookingId}_${at.getTime()}`;

@Injectable()
export class BullBookingTimerQueue implements BookingTimerQueue {
  constructor(@InjectQueue(QueueName.BookingTimers) private readonly queue: Queue) {}

  async add(kind: BookingTimerKind, bookingId: string, at: Date): Promise<void> {
    await this.queue.add(kind, withJobContext({ bookingId }), {
      jobId: timerJobId(kind, bookingId, at),
      delay: Math.max(0, at.getTime() - Date.now()),
      attempts: 5,
      backoff: { type: 'exponential', delay: 5_000 },
      removeOnComplete: true,
      removeOnFail: { age: 7 * 24 * 3600 },
    });
  }

  async remove(kind: 'auto-cancel', bookingId: string): Promise<void> {
    // Removes a waiting or delayed job; a running or finished one is left (it re-checks the booking).
    await this.queue.remove(timerJobId(kind, bookingId, new Date(0)));
  }
}

/** Worker only (BookingWorkerModule). Each job re-checks the booking, so a stale one does nothing. */
@Processor(QueueName.BookingTimers)
export class BookingTimersProcessor extends WorkerHost {
  constructor(
    private readonly autoCancel: AutoCancelBookingUseCase,
    private readonly remind: RemindPendingBookingUseCase,
    @InjectPinoLogger(BookingTimersProcessor.name) private readonly logger: PinoLogger,
  ) {
    super();
  }

  async process(job: Job<TimerJobData>): Promise<void> {
    const { bookingId } = job.data;
    const requestId = requestIdOfJob(job);
    await this.logger.runInContext(
      () =>
        runInJobContext(job, async () => {
          if (job.name === 'auto-cancel') {
            const done = await this.autoCancel.execute(bookingId);
            this.logger.info({ bookingId, event: done ? 'booking.auto_cancelled' : 'booking.auto_cancel_skipped' }, done ? 'Pending booking auto-cancelled' : 'Auto-cancel had nothing to do');
          } else if (job.name === 'reminder') {
            const sent = await this.remind.execute(bookingId);
            this.logger.info({ bookingId, event: sent ? 'booking.pending_reminder' : 'booking.pending_reminder_skipped' }, sent ? 'Pending reminder raised' : 'Reminder had nothing to do');
          } else {
            this.logger.warn({ job: job.name, event: 'booking.timer_unknown' }, 'Unknown booking timer job; skipped');
          }
        }),
      { bindings: requestId ? { requestId } : {} },
    );
  }
}
