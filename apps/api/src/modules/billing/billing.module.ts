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
 * an Admin edits it and sends it to the customer (revision 1); each edit after that, before
 * payment, is a new revision kept with its lines and totals; locked once paid.
 * Later: payments (9.2), completion and the admin fee ledger (9.3), monthly statements (12.x).
 * Publishes: InvoiceIssued (each sent revision; ids, revision and total).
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
