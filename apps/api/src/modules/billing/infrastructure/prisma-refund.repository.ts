import { Injectable } from '@nestjs/common';
import type { Prisma } from '../../../generated/prisma/client.js';
import { OutboxWriter } from '../../../shared/infrastructure/outbox/outbox.writer.js';
import { PrismaTransactions } from '../../../shared/infrastructure/prisma/prisma-transactions.js';
import type { RefundRepository } from '../application/ports/billing.ports.js';
import { Refund } from '../domain/refund.js';

type Row = Prisma.RefundGetPayload<object>;

const toRefund = (r: Row) =>
  Refund.restore({
    id: r.id,
    bookingId: r.bookingId,
    orgId: r.orgId,
    customerId: r.customerId,
    deposit: r.deposit,
    amount: r.amount,
    askedBy: r.askedBy,
    reason: r.reason,
    cancelledAt: r.cancelledAt,
    cancelledBy: r.cancelledBy,
    status: r.status,
    dueBy: r.dueBy,
    proofMediaId: r.proofMediaId,
    refundedAt: r.refundedAt,
    refundedBy: r.refundedBy,
  });

/** billing.refunds (12.5); each write and its events (outbox) join the caller's unit of work. */
@Injectable()
export class PrismaRefundRepository implements RefundRepository {
  constructor(
    private readonly tx: PrismaTransactions,
    private readonly outbox: OutboxWriter,
  ) {}

  async create(refund: Refund) {
    const s = refund.snapshot();
    await this.tx.run(async () => {
      await this.tx.client.refund.create({ data: { ...s } });
      await this.outbox.append(this.tx.client, refund.pullEvents());
    });
  }

  async get(id: string) {
    const row = await this.tx.client.refund.findUnique({ where: { id } });
    return row ? toRefund(row) : null;
  }

  async ofBooking(bookingId: string) {
    const row = await this.tx.client.refund.findUnique({ where: { bookingId } });
    return row ? toRefund(row) : null;
  }

  /** Recording the proof, only while still due. */
  async save(refund: Refund) {
    const s = refund.snapshot();
    return this.tx.run(async () => {
      const moved = await this.tx.client.refund.updateMany({
        where: { id: s.id, status: 'due' },
        data: { status: s.status, proofMediaId: s.proofMediaId, refundedAt: s.refundedAt, refundedBy: s.refundedBy },
      });
      if (moved.count !== 1) return false;
      await this.outbox.append(this.tx.client, refund.pullEvents());
      return true;
    });
  }
}
