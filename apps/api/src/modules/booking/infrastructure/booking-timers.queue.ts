import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Injectable } from '@nestjs/common';
import type { Job, Queue } from 'bullmq';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { QueueName } from '../../../shared/infrastructure/queues/queue-names.js';
import { requestIdOfJob, runInJobContext, withJobContext, type WithJobContext } from '../../../shared/infrastructure/queues/job-context.js';
import { AutoCancelBookingUseCase, ExpireDepositUseCase, ExpireQuoteUseCase, RemindAppointmentUseCase, RemindDepositUseCase, RemindPendingBookingUseCase, RemindPicUseCase } from '../application/booking-timers.use-case.js';
import { ExpireRescheduleUseCase } from '../application/reschedule-booking.use-case.js';
import type { BookingTimerKind, BookingTimerQueue } from '../application/ports/booking-timers.port.js';

type TimerJobData = WithJobContext<{ bookingId: string; ref?: string }>;

/**
 * Job ids make adding idempotent (an outbox retry adds nothing new): `auto-cancel_<id>` once per
 * booking, `reminder_<id>_<start ms>_<at ms>` per reminder of a start (a new time adds its own),
 * `reschedule-expiry_<request id>` per request, `appointment_<id>_<start ms>` per start. BullMQ refuses `:` in custom ids.
 */
export const timerJobId = (kind: BookingTimerKind, bookingId: string, at: Date, ref?: string): string => {
  if (kind === 'auto-cancel') return `auto-cancel_${bookingId}`;
  if (kind === 'reschedule-expiry') return `reschedule-expiry_${ref ?? bookingId}`;
  if (kind === 'appointment') return `appointment_${bookingId}_${Date.parse(ref ?? '')}`;
  if (kind === 'quote-expiry') return `quote-expiry_${bookingId}_${ref ?? ''}`;
  if (kind === 'deposit-expiry') return `deposit-expiry_${bookingId}_${Date.parse(ref ?? '')}`;
  if (kind === 'pic-reminder') return `pic-reminder_${bookingId}_${Date.parse(ref ?? '')}_${at.getTime()}`;
  if (kind === 'deposit-reminder') return `deposit-reminder_${bookingId}_${Date.parse(ref ?? '')}_${at.getTime()}`;
  return ref ? `reminder_${bookingId}_${Date.parse(ref)}_${at.getTime()}` : `reminder_${bookingId}_${at.getTime()}`;
};

@Injectable()
export class BullBookingTimerQueue implements BookingTimerQueue {
  constructor(@InjectQueue(QueueName.BookingTimers) private readonly queue: Queue) {}

  async add(kind: BookingTimerKind, bookingId: string, at: Date, ref?: string): Promise<void> {
    await this.queue.add(kind, withJobContext(ref === undefined ? { bookingId } : { bookingId, ref }), {
      jobId: timerJobId(kind, bookingId, at, ref),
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
    private readonly expireReschedule: ExpireRescheduleUseCase,
    private readonly remindAppointment: RemindAppointmentUseCase,
    private readonly expireQuote: ExpireQuoteUseCase,
    private readonly expireDeposit: ExpireDepositUseCase,
    private readonly remindDeposit: RemindDepositUseCase,
    private readonly remindPic: RemindPicUseCase,
    @InjectPinoLogger(BookingTimersProcessor.name) private readonly logger: PinoLogger,
  ) {
    super();
  }

  async process(job: Job<TimerJobData>): Promise<void> {
    const { bookingId, ref } = job.data;
    const requestId = requestIdOfJob(job);
    await this.logger.runInContext(
      () =>
        runInJobContext(job, async () => {
          if (job.name === 'auto-cancel') {
            const done = await this.autoCancel.execute(bookingId);
            this.logger.info({ bookingId, event: done ? 'booking.auto_cancelled' : 'booking.auto_cancel_skipped' }, done ? 'Pending booking auto-cancelled' : 'Auto-cancel had nothing to do');
          } else if (job.name === 'reminder') {
            const sent = await this.remind.execute(bookingId, ref);
            this.logger.info({ bookingId, event: sent ? 'booking.pending_reminder' : 'booking.pending_reminder_skipped' }, sent ? 'Pending reminder raised' : 'Reminder had nothing to do');
          } else if (job.name === 'reschedule-expiry' && ref) {
            const done = await this.expireReschedule.execute(bookingId, ref);
            this.logger.info(
              { bookingId, requestId: ref, event: done ? 'booking.reschedule_expired' : 'booking.reschedule_expiry_skipped' },
              done ? 'Reschedule request expired' : 'Reschedule expiry had nothing to do',
            );
          } else if (job.name === 'appointment' && ref) {
            const sent = await this.remindAppointment.execute(bookingId, ref);
            this.logger.info(
              { bookingId, event: sent ? 'booking.appointment_reminder' : 'booking.appointment_reminder_skipped' },
              sent ? 'Appointment reminder raised' : 'Appointment reminder had nothing to do',
            );
          } else if (job.name === 'quote-expiry' && ref) {
            const done = await this.expireQuote.execute(bookingId, ref);
            this.logger.info({ bookingId, event: done ? 'booking.quote_expired' : 'booking.quote_expiry_skipped' }, done ? 'Quote expired' : 'Quote expiry had nothing to do');
          } else if (job.name === 'deposit-expiry' && ref) {
            const done = await this.expireDeposit.execute(bookingId, ref);
            this.logger.info({ bookingId, event: done ? 'booking.deposit_expired' : 'booking.deposit_expiry_skipped' }, done ? 'Unpaid deposit cancelled' : 'Deposit expiry had nothing to do');
          } else if (job.name === 'deposit-reminder' && ref) {
            const sent = await this.remindDeposit.execute(bookingId, ref);
            this.logger.info({ bookingId, event: sent ? 'booking.deposit_reminder' : 'booking.deposit_reminder_skipped' }, sent ? 'Deposit reminder raised' : 'Deposit reminder had nothing to do');
          } else if (job.name === 'pic-reminder' && ref) {
            const sent = await this.remindPic.execute(bookingId, ref);
            this.logger.info({ bookingId, event: sent ? 'booking.pic_reminder' : 'booking.pic_reminder_skipped' }, sent ? 'PIC reminder raised' : 'PIC reminder had nothing to do');
          } else {
            this.logger.warn({ job: job.name, event: 'booking.timer_unknown' }, 'Unknown booking timer job; skipped');
          }
        }),
      { bindings: requestId ? { requestId } : {} },
    );
  }
}
