import { Inject, Injectable } from '@nestjs/common';
import { customerPayReminderTimes, depositConfirmReminderTimes, providerConfirmReminderTimes, type PaymentPurpose } from '@sernus/contracts';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { customerReminderDue, providerReminderDue } from '../domain/payment-timers.js';
import {
  BILLING_DEPOSITS,
  BILLING_EVENTS,
  INVOICE_REPOSITORY,
  PAYMENT_REPOSITORY,
  PAYMENT_TIMER_QUEUE,
  REFUND_REPOSITORY,
  type BillingDeposits,
  type BillingEvents,
  type InvoiceRepository,
  type PaymentRepository,
  type PaymentTimerJob,
  type PaymentTimerQueue,
  type RefundRepository,
} from './ports/billing.ports.js';

/**
 * Stuck-payment reminders (9.3), from billing's outbox events: a round of customer reminders when
 * the invoice is sent or a payment is rejected, provider reminders when a payment is submitted.
 * Every job re-checks when it runs, so one left behind does nothing; confirming removes the
 * payment's reminders. The report buttons don't wait on jobs: their times come from the data.
 */
@Injectable()
export class PaymentTimersUseCase {
  constructor(
    @Inject(PAYMENT_TIMER_QUEUE) private readonly queue: PaymentTimerQueue,
    @Inject(PAYMENT_REPOSITORY) private readonly payments: PaymentRepository,
    @Inject(BILLING_DEPOSITS) private readonly deposits: BillingDeposits,
  ) {}

  /** InvoiceIssued or PaymentRejected: the customer's reminders at +1h, +2h, +3h of this round. */
  async roundStarted(input: { invoiceId: string; bookingId: string }, from: Date): Promise<void> {
    const times = customerPayReminderTimes(from);
    for (const [i, at] of times.entries()) await this.queue.add({ kind: 'customer-reminder', bookingId: input.bookingId, invoiceId: input.invoiceId, from: from.toISOString(), n: i + 1 }, at);
  }

  /** PaymentSubmitted: the provider's reminders at +1h, +2h; a deposit's at +2h and 6 hours before the first day (12.3). */
  async paymentSubmitted(input: { paymentId: string; purpose: PaymentPurpose; bookingId: string }, submittedAt: Date): Promise<void> {
    const times = input.purpose === 'deposit' ? await this.depositTimes(input.bookingId, submittedAt) : providerConfirmReminderTimes(submittedAt);
    for (const [i, at] of times.entries()) await this.queue.add({ kind: 'provider-reminder', paymentId: input.paymentId, n: i + 1 }, at);
  }

  private async depositTimes(bookingId: string, submittedAt: Date): Promise<Date[]> {
    const deposit = await this.deposits.of(bookingId);
    return deposit ? depositConfirmReminderTimes(submittedAt, deposit.latest) : [];
  }

  /** PaymentConfirmed: the payment's reminders go (the customer's stopped when it was submitted). */
  async paymentConfirmed(input: { paymentId: string }): Promise<void> {
    for (const n of providerConfirmReminderTimes(new Date(0)).map((_, i) => i + 1)) await this.queue.remove({ kind: 'provider-reminder', paymentId: input.paymentId, n });
  }
}

/** A reminder job runs: the reminder event goes out only if it is still due. False when there was nothing to do. */
@Injectable()
export class RunPaymentTimerUseCase {
  constructor(
    @Inject(INVOICE_REPOSITORY) private readonly invoices: InvoiceRepository,
    @Inject(PAYMENT_REPOSITORY) private readonly payments: PaymentRepository,
    @Inject(REFUND_REPOSITORY) private readonly refunds: RefundRepository,
    @Inject(BILLING_EVENTS) private readonly events: BillingEvents,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(job: PaymentTimerJob): Promise<boolean> {
    const event = job.kind === 'customer-reminder' ? await this.customer(job) : job.kind === 'provider-reminder' ? await this.provider(job) : await this.refund(job);
    if (!event) return false;
    await this.events.announce([event]);
    return true;
  }

  private async customer(job: Extract<PaymentTimerJob, { kind: 'customer-reminder' }>) {
    const found = await this.invoices.get(job.bookingId);
    if (!found || found.snapshot().id !== job.invoiceId) return null;
    const invoice = { ...found.snapshot(), total: found.balance() };
    const payments = (await this.payments.ofInvoice(invoice.id)).map((p) => p.snapshot());
    return customerReminderDue({ invoice, payments, from: new Date(job.from), n: job.n, now: this.clock.now() });
  }

  /** A refund still due (12.5): its reminder, overdue from the deadline on. */
  private async refund(job: Extract<PaymentTimerJob, { kind: 'refund-reminder' }>) {
    const refund = await this.refunds.get(job.refundId);
    if (!refund || !refund.remind({ n: job.n, now: this.clock.now() })) return null;
    return refund.pullEvents()[0] ?? null;
  }

  private async provider(job: Extract<PaymentTimerJob, { kind: 'provider-reminder' }>) {
    const payment = await this.payments.get(job.paymentId);
    return payment ? providerReminderDue({ payment: payment.snapshot(), n: job.n, now: this.clock.now() }) : null;
  }
}
