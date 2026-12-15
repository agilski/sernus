import { Module } from '@nestjs/common';
import { CLOCK, systemClock } from '../../shared/application/clock.js';
import { BookingModule } from '../booking/booking.module.js';
import { MediaModule } from '../media/media.module.js';
import { ProvidersModule } from '../providers/providers.module.js';
import { FinishAndInvoiceUseCase, InvoicesUseCase } from './application/invoices.js';
import { PaymentsUseCase } from './application/payments.js';
import { BILLING_JOBS, INVOICE_REPOSITORY, PAYMENT_DETAILS, PAYMENT_PROOFS, PAYMENT_REPOSITORY } from './application/ports/billing.ports.js';
import { BillingJobsAdapter, PaymentDetailsAdapter, PaymentProofRule, PaymentProofsAdapter } from './infrastructure/adapters.js';
import { PrismaInvoiceRepository } from './infrastructure/prisma-invoice.repository.js';
import { PrismaPaymentRepository } from './infrastructure/prisma-payment.repository.js';
import { InvoicesController } from './presentation/invoices.controller.js';
import { PaymentsController } from './presentation/payments.controller.js';

/**
 * Billing bounded context.
 * Owns: the final invoice of each booking (9.1): drafted when the job finishes (booking's Finish
 * calls back into billing in the same transaction, so there is no Finished booking without one),
 * from the booked service or the Owner's or an Admin's lines; the team sees the draft, the Owner or
 * an Admin edits it and submits it to the customer once, after which it never changes (a wrong one
 * is reopened only by Sernus support, 13.1).
 * Payments of it (9.2), straight to the provider: transfer or QRIS with the customer's proof (the
 * Owner or an Admin confirms or rejects it), or cash on standard bookings (the customer's "I paid in
 * cash", then the member who did the job confirms or reports it not received). One open payment per
 * invoice. A confirmed payment marks the invoice paid and completes the booking (booking's Complete
 * calls back into billing in the same transaction).
 * Later: the admin fee ledger and payment reminders (9.3), monthly statements (12.x).
 * Publishes: InvoiceIssued, PaymentSubmitted, PaymentConfirmed, PaymentRejected, CashNotReceived,
 * PaymentReminderSent (ids, amounts and reason codes only).
 * Postgres schema: billing.* (invoices, invoice_revisions, invoice_lines, payments; no other module reads them).
 * Uses: booking's FinishJobUseCase, CompleteJobUseCase and JobMembers, providers' ProviderPaymentDetails,
 * MediaService (proofs; the media rule for subject `payment`). Billing imports them, never the other way.
 */
@Module({
  imports: [BookingModule, ProvidersModule, MediaModule],
  controllers: [InvoicesController, PaymentsController],
  providers: [
    FinishAndInvoiceUseCase,
    InvoicesUseCase,
    PaymentsUseCase,
    PaymentProofRule,
    { provide: CLOCK, useValue: systemClock },
    { provide: INVOICE_REPOSITORY, useClass: PrismaInvoiceRepository },
    { provide: PAYMENT_REPOSITORY, useClass: PrismaPaymentRepository },
    { provide: BILLING_JOBS, useClass: BillingJobsAdapter },
    { provide: PAYMENT_DETAILS, useClass: PaymentDetailsAdapter },
    { provide: PAYMENT_PROOFS, useClass: PaymentProofsAdapter },
  ],
  exports: [],
})
export class BillingModule {}
