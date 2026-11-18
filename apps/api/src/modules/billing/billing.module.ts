import { Module } from '@nestjs/common';

/**
 * Billing bounded context.
 * Owns: Final invoices, line items, payment records, proof of transfer, commission ledger and monthly statements.
 * Publishes: InvoiceIssued, PaymentRecorded.
 * Postgres schema: billing.* (no other module reads these tables).
 *
 * Layers:
 *   domain/          entities, value objects, domain events — no NestJS imports
 *   application/     use cases and ports (interfaces) the domain needs
 *   infrastructure/  Prisma repositories and adapters implementing those ports
 *   presentation/    HTTP controllers and WebSocket gateways
 */
@Module({
  imports: [],
  controllers: [],
  providers: [],
  exports: [],
})
export class BillingModule {}
