import { Injectable } from '@nestjs/common';
import { newId } from '../../../shared/domain/id.js';
import type { DomainEvent } from '../../../shared/domain/domain-event.js';
import { OutboxWriter } from '../../../shared/infrastructure/outbox/outbox.writer.js';
import { PrismaTransactions } from '../../../shared/infrastructure/prisma/prisma-transactions.js';
import type { AdminFeeLedger, BillingEvents } from '../application/ports/billing.ports.js';

/** billing.admin_fee_entries: one per completed booking, written in the confirming transaction. */
@Injectable()
export class PrismaAdminFeeLedger implements AdminFeeLedger {
  constructor(private readonly tx: PrismaTransactions) {}

  async record(entry: Parameters<AdminFeeLedger['record']>[0]) {
    await this.tx.client.adminFeeEntry.create({ data: { id: newId(), ...entry } });
  }
}

/** Events with no state change (a reminder is due), straight to the outbox. */
@Injectable()
export class OutboxBillingEvents implements BillingEvents {
  constructor(
    private readonly tx: PrismaTransactions,
    private readonly outbox: OutboxWriter,
  ) {}

  announce(events: readonly DomainEvent<string, unknown>[]) {
    return this.tx.run(() => this.outbox.append(this.tx.client, [...events]));
  }
}
