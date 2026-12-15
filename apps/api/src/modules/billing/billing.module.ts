import { Module } from '@nestjs/common';
import { CLOCK, systemClock } from '../../shared/application/clock.js';
import { BookingModule } from '../booking/booking.module.js';
import { FinishAndInvoiceUseCase, InvoicesUseCase } from './application/invoices.js';
import { BILLING_JOBS, INVOICE_REPOSITORY } from './application/ports/billing.ports.js';
import { BillingJobsAdapter } from './infrastructure/adapters.js';
import { PrismaInvoiceRepository } from './infrastructure/prisma-invoice.repository.js';
import { InvoicesController } from './presentation/invoices.controller.js';

/**
 * Billing bounded context.
 * Owns: the final invoice of each booking (9.1): drafted when the job finishes (booking's Finish
 * calls back into billing in the same transaction, so there is no Finished booking without one),
 * from the booked service or the Owner's or an Admin's lines; the team sees the draft, the Owner or
 * an Admin edits it and submits it to the customer once, after which it never changes (a wrong one
 * is reopened only by Sernus support, 13.1).
 * Later: payments (9.2), completion and the admin fee ledger (9.3), monthly statements (12.x).
 * Publishes: InvoiceIssued (the submit; ids and the total).
 * Postgres schema: billing.* (invoices, invoice_revisions, invoice_lines; no other module reads them).
 * Uses: booking's FinishJobUseCase and JobMembers (billing imports booking, never the other way).
 */
@Module({
  imports: [BookingModule],
  controllers: [InvoicesController],
  providers: [
    FinishAndInvoiceUseCase,
    InvoicesUseCase,
    { provide: CLOCK, useValue: systemClock },
    { provide: INVOICE_REPOSITORY, useClass: PrismaInvoiceRepository },
    { provide: BILLING_JOBS, useClass: BillingJobsAdapter },
  ],
  exports: [],
})
export class BillingModule {}
