import { Module, type OnModuleInit } from '@nestjs/common';
import { OutboxHandlers } from '../../shared/infrastructure/outbox/outbox-handlers.js';
import { CLOCK, systemClock } from '../../shared/application/clock.js';
import { BookingModule } from '../booking/booking.module.js';
import { CatalogModule } from '../catalog/catalog.module.js';
import { MediaModule } from '../media/media.module.js';
import { ProvidersModule } from '../providers/providers.module.js';
import { BillingSupport } from './application/billing-support.js';
import { FinishAndInvoiceUseCase, InvoicesUseCase } from './application/invoices.js';
import { PaymentTimersUseCase, RunPaymentTimerUseCase } from './application/payment-timers.js';
import { DepositPaymentsUseCase } from './application/deposit-payments.js';
import { PaymentsUseCase } from './application/payments.js';
import { RefundsUseCase, RefundTimersUseCase } from './application/refunds.js';
import {
  ADMIN_FEE_LEDGER,
  BILLING_DEPOSITS,
  BILLING_EVENTS,
  BILLING_JOBS,
  BILLING_WARRANTIES,
  INVOICE_REPOSITORY,
  PAYMENT_DETAILS,
  PAYMENT_PROOFS,
  PAYMENT_REPOSITORY,
  PAYMENT_TIMER_QUEUE,
  PROVIDER_TIME_ZONES,
  REFUND_PROOFS,
  REFUND_REPOSITORY,
} from './application/ports/billing.ports.js';
import type { InvoiceIssued } from './domain/invoice.js';
import type { PaymentConfirmed, PaymentRejected, PaymentSubmitted, PaymentVoided } from './domain/payment.js';
import type { RefundDue, RefundRecorded } from './domain/refund.js';
import {
  BillingDepositsAdapter,
  BillingJobsAdapter,
  BillingWarrantiesAdapter,
  PaymentDetailsAdapter,
  PaymentProofRule,
  PaymentProofsAdapter,
  ProviderTimeZonesAdapter,
  RefundProofRule,
  RefundProofsAdapter,
} from './infrastructure/adapters.js';
import { BullPaymentTimerQueue } from './infrastructure/payment-timers.queue.js';
import { OutboxBillingEvents, PrismaAdminFeeLedger } from './infrastructure/prisma-billing-ledger.js';
import { PrismaInvoiceRepository } from './infrastructure/prisma-invoice.repository.js';
import { PrismaPaymentRepository } from './infrastructure/prisma-payment.repository.js';
import { PrismaRefundRepository } from './infrastructure/prisma-refund.repository.js';
import { InvoicesController } from './presentation/invoices.controller.js';
import { PaymentsController } from './presentation/payments.controller.js';
import { RefundsController } from './presentation/refunds.controller.js';

/**
 * Billing bounded context.
 * Owns: the final invoice of each booking (9.1): drafted when the job finishes (booking's Finish
 * calls back into billing in the same transaction, so there is no Finished booking without one),
 * from the booked service or the Owner's or an Admin's lines; the team sees the draft, the Owner or
 * an Admin edits it and submits it to the customer once, after which it never changes (a wrong one
 * is reopened only by Sernus support, 13.1). Sending it keeps a copy of the catalog's warranties
 * covering the booked service, each ending the length after the day the job finished (11.2).
 * Payments of it (9.2), straight to the provider: transfer or QRIS with the customer's proof (the
 * Owner or an Admin confirms or rejects it), or cash on standard bookings (the customer's "I paid in
 * cash", then the member who did the job confirms or reports it not received). One open payment per
 * invoice. A confirmed payment marks the invoice paid and completes the booking (booking's Complete
 * calls back into billing in the same transaction).
 * Completion (9.3): the admin fee entry (Rp 0 while waived) is written with the confirmation; stuck-payment
 * reminder jobs (customer +1h/+2h/+3h after the send or a rejection, provider +1h/+2h after a submit) raise
 * PaymentReminderDue and PaymentConfirmReminderDue for notifications (10.x); the payment screen gives the
 * report unlock times (Customer didn't pay +5h, Report a payment problem +3h). Later: monthly statements (13.2).
 * Deposits (12.3): a quote's deposit is paid on the same routes before the invoice (purpose `deposit`, no
 * invoice, transfer or QRIS only, managers decide); booking's BookingDeposits keeps the deadline and moves
 * the booking. A waiting deposit proof reminds the managers 2 hours after it is sent and 6 hours before the first day.
 * Balance and refunds (12.5): a quote's invoice starts from its quote lines and keeps the deposit paid; the customer
 * pays the balance (an invoice below the deposit can't be sent; equal to it, sending completes the booking). Cancelling
 * a quote after its deposit (POST /provider/bookings/:id/cancel-with-refund) calls booking's BookingDeposits and opens a
 * refund in the same transaction; the Owner or an Admin uploads the transfer proof within 3 days (reminders at +1, +2, +3 days).
 * Support (13.1): BillingSupport (exported) lets Sernus, from a report, void the open payment and stop cash (the customer
 * pays again by transfer or QRIS), mark the open payment received (the booking completes) or reopen a wrong sent invoice once.
 * Publishes: InvoiceIssued, InvoiceReopened, PaymentSubmitted, PaymentConfirmed, PaymentRejected, PaymentVoided, CashNotReceived,
 * PaymentReminderDue, PaymentConfirmReminderDue, RefundDue, RefundReminderDue, RefundRecorded (ids, amounts and reason codes only).
 * Postgres schema: billing.* (invoices, invoice_revisions, invoice_lines, payments, admin_fee_entries, refunds; no other module reads them).
 * Timer jobs run in the worker only (BillingWorkerModule).
 * Uses: booking's FinishJobUseCase, CompleteJobUseCase and JobMembers, providers' ProviderPaymentDetails,
 * MediaService (proofs; the media rules for subjects `payment` and `refund`). Billing imports them, never the other way.
 */
@Module({
  imports: [BookingModule, ProvidersModule, CatalogModule, MediaModule],
  controllers: [InvoicesController, PaymentsController, RefundsController],
  providers: [
    FinishAndInvoiceUseCase,
    InvoicesUseCase,
    PaymentsUseCase,
    DepositPaymentsUseCase,
    PaymentTimersUseCase,
    RunPaymentTimerUseCase,
    PaymentProofRule,
    RefundsUseCase,
    RefundTimersUseCase,
    RefundProofRule,
    BillingSupport,
    { provide: CLOCK, useValue: systemClock },
    { provide: REFUND_REPOSITORY, useClass: PrismaRefundRepository },
    { provide: REFUND_PROOFS, useClass: RefundProofsAdapter },
    { provide: INVOICE_REPOSITORY, useClass: PrismaInvoiceRepository },
    { provide: PAYMENT_REPOSITORY, useClass: PrismaPaymentRepository },
    { provide: BILLING_JOBS, useClass: BillingJobsAdapter },
    { provide: BILLING_DEPOSITS, useClass: BillingDepositsAdapter },
    { provide: PAYMENT_DETAILS, useClass: PaymentDetailsAdapter },
    { provide: BILLING_WARRANTIES, useClass: BillingWarrantiesAdapter },
    { provide: PROVIDER_TIME_ZONES, useClass: ProviderTimeZonesAdapter },
    { provide: PAYMENT_PROOFS, useClass: PaymentProofsAdapter },
    { provide: PAYMENT_TIMER_QUEUE, useClass: BullPaymentTimerQueue },
    { provide: BILLING_EVENTS, useClass: OutboxBillingEvents },
    { provide: ADMIN_FEE_LEDGER, useClass: PrismaAdminFeeLedger },
  ],
  exports: [RunPaymentTimerUseCase, BillingSupport],
})
export class BillingModule implements OnModuleInit {
  constructor(
    private readonly handlers: OutboxHandlers,
    private readonly timers: PaymentTimersUseCase,
    private readonly refundTimers: RefundTimersUseCase,
  ) {}

  onModuleInit(): void {
    this.handlers.on<InvoiceIssued['payload']>('InvoiceIssued', 'billing.pay-reminders', ({ payload, occurredAt }) => this.timers.roundStarted(payload, new Date(occurredAt)));
    // A rejected deposit's reminders follow its new deadline (booking's DepositDue), not this round.
    this.handlers.on<PaymentRejected['payload']>('PaymentRejected', 'billing.pay-reminders-again', async ({ payload, occurredAt }) => {
      if (payload.invoiceId) await this.timers.roundStarted({ invoiceId: payload.invoiceId, bookingId: payload.bookingId }, new Date(occurredAt));
    });
    // Sernus voided a payment on a report (13.1): a fresh round of the customer's reminders.
    this.handlers.on<PaymentVoided['payload']>('PaymentVoided', 'billing.pay-reminders-voided', async ({ payload, occurredAt }) => {
      if (payload.invoiceId) await this.timers.roundStarted({ invoiceId: payload.invoiceId, bookingId: payload.bookingId }, new Date(occurredAt));
    });
    this.handlers.on<PaymentSubmitted['payload']>('PaymentSubmitted', 'billing.confirm-reminders', ({ payload, occurredAt }) => this.timers.paymentSubmitted(payload, new Date(occurredAt)));
    this.handlers.on<PaymentConfirmed['payload']>('PaymentConfirmed', 'billing.clear-confirm-reminders', ({ payload }) => this.timers.paymentConfirmed(payload));
    this.handlers.on<RefundDue['payload']>('RefundDue', 'billing.refund-reminders', ({ payload, occurredAt }) => this.refundTimers.refundDue(payload, new Date(occurredAt)));
    this.handlers.on<RefundRecorded['payload']>('RefundRecorded', 'billing.clear-refund-reminders', ({ payload }) => this.refundTimers.refundRecorded(payload));
  }
}
