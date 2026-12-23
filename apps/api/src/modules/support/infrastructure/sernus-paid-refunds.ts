import { Injectable } from '@nestjs/common';
import { PrismaTransactions } from '../../../shared/infrastructure/prisma/prisma-transactions.js';
import type { SernusPaidRefund, SernusRefundSource } from '../../billing/application/ports/statements.ports.js';

/**
 * Billing's statements read the refunds Sernus paid for a business (13.1's missed requests) through
 * this, registered with billing's SernusRefunds at start-up: support's tables stay support's.
 */
@Injectable()
export class SernusPaidRefundsSource implements SernusRefundSource {
  constructor(private readonly tx: PrismaTransactions) {}

  async paidIn(from: Date, to: Date): Promise<SernusPaidRefund[]> {
    const rows = await this.tx.client.reportRefund.findMany({
      where: { status: 'sernus_paid', paidAt: { gte: from, lt: to } },
      select: { id: true, reportId: true, orgId: true, bookingId: true, amount: true, paidAt: true, report: { select: { reference: true } } },
      orderBy: { paidAt: 'asc' },
    });
    return rows.map((r) => ({ refundRequestId: r.id, reportId: r.reportId, reportReference: r.report.reference, orgId: r.orgId, bookingId: r.bookingId, amount: r.amount, paidAt: r.paidAt! }));
  }
}
