import { Injectable } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client.js';
import { OutboxWriter } from '../../../shared/infrastructure/outbox/outbox.writer.js';
import { PrismaTransactions } from '../../../shared/infrastructure/prisma/prisma-transactions.js';
import type { PaymentRepository } from '../application/ports/billing.ports.js';
import { Payment } from '../domain/payment.js';

type Row = Prisma.PaymentGetPayload<object>;

/** payments_one_open_key / payments_one_open_deposit_key: an open payment already exists (a concurrent submit). */
const isOpenTaken = (error: unknown) => error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';

const toPayment = (r: Row) =>
  Payment.restore({
    id: r.id,
    purpose: r.purpose,
    invoiceId: r.invoiceId,
    bookingId: r.bookingId,
    orgId: r.orgId,
    customerId: r.customerId,
    method: r.method,
    amount: r.amount,
    proofMediaId: r.proofMediaId,
    status: r.status,
    submittedAt: r.submittedAt,
    decidedAt: r.decidedAt,
    decidedBy: r.decidedBy,
    rejection: r.rejectReason ? { reason: r.rejectReason, note: r.note } : null,
    cashNotReceived: r.cashNotReceivedReason ? { reason: r.cashNotReceivedReason, note: r.note } : null,
  });

/** billing.payments; each write and its events (outbox) join the caller's unit of work. */
@Injectable()
export class PrismaPaymentRepository implements PaymentRepository {
  constructor(
    private readonly tx: PrismaTransactions,
    private readonly outbox: OutboxWriter,
  ) {}

  async create(payment: Payment) {
    const s = payment.snapshot();
    try {
      await this.tx.run(async () => {
        await this.tx.client.payment.create({
          data: {
            id: s.id,
            purpose: s.purpose,
            invoiceId: s.invoiceId,
            bookingId: s.bookingId,
            orgId: s.orgId,
            customerId: s.customerId,
            method: s.method,
            amount: s.amount,
            proofMediaId: s.proofMediaId,
            status: s.status,
            submittedAt: s.submittedAt,
          },
        });
        await this.outbox.append(this.tx.client, payment.pullEvents());
      });
      return true;
    } catch (error) {
      if (isOpenTaken(error)) return false;
      throw error;
    }
  }

  async get(id: string) {
    const row = await this.tx.client.payment.findUnique({ where: { id } });
    return row ? toPayment(row) : null;
  }

  async ofInvoice(invoiceId: string) {
    const rows = await this.tx.client.payment.findMany({ where: { invoiceId }, orderBy: [{ submittedAt: 'desc' }, { id: 'desc' }] });
    return rows.map(toPayment);
  }

  async ofDeposit(bookingId: string) {
    const rows = await this.tx.client.payment.findMany({ where: { bookingId, purpose: 'deposit' }, orderBy: [{ submittedAt: 'desc' }, { id: 'desc' }] });
    return rows.map(toPayment);
  }

  async save(payment: Payment) {
    const s = payment.snapshot();
    return this.tx.run(async () => {
      const moved = await this.tx.client.payment.updateMany({
        // Open payments only: waiting, or cash not received (Sernus decides it on a report, 13.1).
        where: { id: s.id, status: { in: ['pending', 'not_received'] } },
        data: {
          status: s.status,
          decidedAt: s.decidedAt,
          decidedBy: s.decidedBy,
          rejectReason: s.rejection?.reason ?? null,
          cashNotReceivedReason: s.cashNotReceived?.reason ?? null,
          note: s.rejection?.note ?? s.cashNotReceived?.note ?? null,
        },
      });
      if (moved.count !== 1) return false;
      await this.outbox.append(this.tx.client, payment.pullEvents());
      return true;
    });
  }
}
