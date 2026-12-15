import { Injectable } from '@nestjs/common';
import { OutboxWriter } from '../../../shared/infrastructure/outbox/outbox.writer.js';
import { PrismaTransactions } from '../../../shared/infrastructure/prisma/prisma-transactions.js';
import type { InvoiceRepository } from '../application/ports/billing.ports.js';
import { Invoice } from '../domain/invoice.js';

/**
 * billing.invoices, invoice_revisions and invoice_lines. Revision 0 holds the draft's lines (rewritten
 * while it changes); revision 1 is what was submitted, never changed. Paid and reminders change only the
 * invoice row. Writes join the caller's unit of work.
 */
@Injectable()
export class PrismaInvoiceRepository implements InvoiceRepository {
  constructor(
    private readonly tx: PrismaTransactions,
    private readonly outbox: OutboxWriter,
  ) {}

  async create(invoice: Invoice) {
    const s = invoice.snapshot();
    await this.tx.run(async () => {
      await this.tx.client.invoice.create({
        data: {
          id: s.id,
          bookingId: s.bookingId,
          orgId: s.orgId,
          customerId: s.customerId,
          status: s.status,
          version: s.version,
          revision: s.revision,
          adminFee: s.adminFee.amount,
          adminFeeWaived: s.adminFee.waived,
          issuedAt: s.issuedAt,
          updatedAt: s.updatedAt,
          updatedBy: s.updatedBy,
          allowsCash: s.allowsCash,
          remindedAt: s.remindedAt,
        },
      });
      await this.writeLines(invoice);
    });
  }

  async get(bookingId: string) {
    const row = await this.tx.client.invoice.findUnique({ where: { bookingId } });
    if (!row) return null;
    const lines = await this.tx.client.invoiceLine.findMany({ where: { invoiceId: row.id, revision: row.revision }, orderBy: { position: 'asc' } });
    return Invoice.restore({
      id: row.id,
      bookingId: row.bookingId,
      orgId: row.orgId,
      customerId: row.customerId,
      status: row.status,
      version: row.version,
      revision: row.revision,
      adminFee: { amount: row.adminFee, waived: row.adminFeeWaived },
      lines: lines.map((l) => ({ description: l.description, qty: l.qty, unitPrice: l.unitPrice })),
      issuedAt: row.issuedAt,
      updatedAt: row.updatedAt,
      updatedBy: row.updatedBy,
      allowsCash: row.allowsCash,
      remindedAt: row.remindedAt,
    });
  }

  async save(invoice: Invoice, seenVersion: number) {
    const s = invoice.snapshot();
    return this.tx.run(async () => {
      const moved = await this.tx.client.invoice.updateMany({
        where: { id: s.id, version: seenVersion, status: 'draft' },
        data: { status: s.status, version: s.version, revision: s.revision, issuedAt: s.issuedAt, updatedAt: s.updatedAt, updatedBy: s.updatedBy },
      });
      if (moved.count !== 1) return false;
      await this.writeLines(invoice);
      return true;
    });
  }

  /** A submitted invoice's change: paid, or a reminder sent. The lines never change from here. */
  async update(invoice: Invoice, seenVersion: number) {
    const s = invoice.snapshot();
    return this.tx.run(async () => {
      const moved = await this.tx.client.invoice.updateMany({
        where: { id: s.id, version: seenVersion, status: { not: 'draft' } },
        data: { status: s.status, version: s.version, remindedAt: s.remindedAt },
      });
      if (moved.count !== 1) return false;
      await this.outbox.append(this.tx.client, invoice.pullEvents());
      return true;
    });
  }

  /** The current lines: the draft's (revision 0, replaced) or the submitted ones (revision 1); then InvoiceIssued, if any. */
  private async writeLines(invoice: Invoice) {
    const s = invoice.snapshot();
    const { subtotal, total } = invoice.totals();
    if (s.revision === 0) await this.tx.client.invoiceRevision.deleteMany({ where: { invoiceId: s.id, revision: 0 } });
    await this.tx.client.invoiceRevision.create({ data: { invoiceId: s.id, revision: s.revision, subtotal, total, issuedBy: s.updatedBy, issuedAt: s.updatedAt } });
    await this.tx.client.invoiceLine.createMany({ data: s.lines.map((l, position) => ({ invoiceId: s.id, revision: s.revision, position, ...l })) });
    await this.outbox.append(this.tx.client, invoice.pullEvents());
  }
}
