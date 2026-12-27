import { Injectable } from '@nestjs/common';
import { OutboxWriter } from '../../../shared/infrastructure/outbox/outbox.writer.js';
import { PrismaTransactions } from '../../../shared/infrastructure/prisma/prisma-transactions.js';
import type { InvoiceRepository } from '../application/ports/billing.ports.js';
import { Invoice, type BookedServices } from '../domain/invoice.js';

/** A DATE column as YYYY-MM-DD (Prisma reads it as midnight UTC). */
const day = (d: Date) => d.toISOString().slice(0, 10);
/** Null without a finish day or services (invoices before 11.2, custom quote jobs). */
const bookedOf = (services: BookedServices['services'], finishedOn: Date | null): BookedServices | null =>
  finishedOn && services.length > 0 ? { services: services.map(({ listingId, title }) => ({ listingId, title })), finishedOn: day(finishedOn) } : null;

/**
 * billing.invoices, invoice_revisions, invoice_lines and invoice_warranties. Revision 0 holds the draft's lines (rewritten
 * while it changes); revision 1 is what was submitted, never changed (after Sernus reopens it, 13.1, the
 * resend is revision 2 and revision 1 stays as history). Paid changes only the invoice row. Writes join
 * the caller's unit of work.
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
          depositPaid: s.deposit,
          bookedServices: s.booked?.services ?? [],
          finishedOn: s.booked ? new Date(`${s.booked.finishedOn}T00:00:00Z`) : null,
        },
      });
      await this.writeLines(invoice);
    });
  }

  async lock(bookingId: string) {
    await this.tx.client.$queryRaw`SELECT 1 FROM billing.invoices WHERE booking_id = ${bookingId}::uuid FOR UPDATE`;
  }

  async get(bookingId: string) {
    const row = await this.tx.client.invoice.findUnique({ where: { bookingId }, include: { warranties: { orderBy: { position: 'asc' } } } });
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
      deposit: row.depositPaid,
      reopenedAt: row.reopenedAt,
      booked: bookedOf(row.bookedServices as BookedServices['services'], row.finishedOn),
      warranties: row.warranties.map((w) => ({
        title: w.title,
        covered: w.covered,
        length: { value: w.lengthValue, unit: w.lengthUnit },
        serviceTitle: w.serviceTitle,
        endsOn: day(w.endsOn),
      })),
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
      // Sent: the warranty copy, written once (only a draft gets here, and sending happens once).
      if (s.status === 'issued' && s.warranties.length > 0) {
        await this.tx.client.invoiceWarranty.createMany({
          data: s.warranties.map((w, position) => ({
            invoiceId: s.id,
            position,
            title: w.title,
            covered: w.covered,
            lengthValue: w.length.value,
            lengthUnit: w.length.unit,
            serviceTitle: w.serviceTitle,
            endsOn: new Date(`${w.endsOn}T00:00:00Z`),
          })),
        });
      }
      return true;
    });
  }

  /** A submitted invoice's change: paid, or no more cash (Sernus, 13.1). The lines never change from here. */
  async update(invoice: Invoice, seenVersion: number) {
    const s = invoice.snapshot();
    return this.tx.run(async () => {
      const moved = await this.tx.client.invoice.updateMany({
        where: { id: s.id, version: seenVersion, status: { not: 'draft' } },
        data: { status: s.status, version: s.version, allowsCash: s.allowsCash },
      });
      if (moved.count !== 1) return false;
      await this.outbox.append(this.tx.client, invoice.pullEvents());
      return true;
    });
  }

  /** Sernus reopened it (13.1): back to a draft whose revision 0 copies the sent lines; the warranty copy goes. */
  async reopen(invoice: Invoice, seenVersion: number) {
    const s = invoice.snapshot();
    return this.tx.run(async () => {
      const moved = await this.tx.client.invoice.updateMany({
        where: { id: s.id, version: seenVersion, status: 'issued', reopenedAt: null },
        data: { status: s.status, version: s.version, revision: s.revision, issuedAt: null, reopenedAt: s.reopenedAt },
      });
      if (moved.count !== 1) return false;
      await this.tx.client.invoiceWarranty.deleteMany({ where: { invoiceId: s.id } });
      await this.writeLines(invoice);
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
