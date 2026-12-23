import { Injectable } from '@nestjs/common';
import type { StatementStatus } from '@sernus/contracts';
import type { AdminFeeStatement as StatementRow } from '../../../generated/prisma/client.js';
import type { AdminAuditRecord } from '../../../shared/application/admin-audit.port.js';
import { newId } from '../../../shared/domain/id.js';
import { AdminAuditWriter } from '../../../shared/infrastructure/admin-audit/admin-audit.writer.js';
import { OutboxWriter } from '../../../shared/infrastructure/outbox/outbox.writer.js';
import { PrismaTransactions } from '../../../shared/infrastructure/prisma/prisma-transactions.js';
import type { AdminFeeEntries, StatementLineRecord, StatementReferences, StatementRepository } from '../application/ports/statements.ports.js';
import { Statement } from '../domain/statement.js';

const toDate = (day: string) => new Date(`${day}T00:00:00Z`);
const toDay = (d: Date) => d.toISOString().slice(0, 10);

const toStatement = (r: StatementRow) =>
  Statement.restore({
    id: r.id,
    orgId: r.orgId,
    month: r.month,
    reference: r.reference,
    feesTotal: r.feesTotal,
    bookingCount: r.bookingCount,
    sernusRefundsTotal: r.sernusRefundsTotal,
    amountDue: r.amountDue,
    dueOn: toDay(r.dueOn),
    status: r.status,
    issuedAt: r.issuedAt,
    version: r.version,
    remindersSent: r.remindersSent,
    proofRejections: r.proofRejections,
    proofMediaId: r.proofMediaId,
    proofSentAt: r.proofSentAt,
    proofSentBy: r.proofSentBy,
    rejectionReason: r.rejectionReason,
    rejectedAt: r.rejectedAt,
    rejectedBy: r.rejectedBy,
    overdueSince: r.overdueSince,
    bookingsPausedAt: r.bookingsPausedAt,
    paidAt: r.paidAt,
    paidBy: r.paidBy,
  });

const NEWEST_FIRST = [{ month: 'desc' as const }, { reference: 'asc' as const }];
/** As `Statement.pausesBookings`: overdue, or a proof sent after a rejection. */
const PAUSABLE = [{ status: 'overdue' as const }, { status: 'proof_sent' as const, proofRejections: { gt: 0 } }];

/** billing.admin_fee_statements and their lines; events to the outbox, Sernus's actions to the admin log, in the same transaction. */
@Injectable()
export class PrismaStatementRepository implements StatementRepository {
  constructor(
    private readonly tx: PrismaTransactions,
    private readonly outbox: OutboxWriter,
    private readonly audit: AdminAuditWriter,
  ) {}

  async exists(orgId: string, month: string) {
    return (await this.tx.client.adminFeeStatement.count({ where: { orgId, month } })) > 0;
  }

  async create(statement: Statement, lines: readonly StatementLineRecord[]) {
    const { version: _version, dueOn, ...s } = statement.snapshot();
    return this.tx.run(async () => {
      // ON CONFLICT DO NOTHING: a business that already has the month's statement leaves the transaction usable.
      const { count } = await this.tx.client.adminFeeStatement.createMany({ data: [{ ...s, dueOn: toDate(dueOn), version: 0 }], skipDuplicates: true });
      if (count !== 1) return false;
      if (lines.length > 0) {
        await this.tx.client.adminFeeStatementLine.createMany({ data: lines.map((l, position) => ({ id: newId(), statementId: s.id, position, ...l })) });
      }
      await this.outbox.append(this.tx.client, statement.pullEvents());
      return true;
    });
  }

  async get(id: string) {
    const row = await this.tx.client.adminFeeStatement.findUnique({ where: { id } });
    return row ? toStatement(row) : null;
  }

  async save(statement: Statement, seenVersion: number, audit: readonly AdminAuditRecord[] = []) {
    const s = statement.snapshot();
    return this.tx.run(async () => {
      const moved = await this.tx.client.adminFeeStatement.updateMany({
        where: { id: s.id, version: seenVersion },
        data: {
          status: s.status,
          version: seenVersion + 1,
          remindersSent: s.remindersSent,
          proofRejections: s.proofRejections,
          proofMediaId: s.proofMediaId,
          proofSentAt: s.proofSentAt,
          proofSentBy: s.proofSentBy,
          rejectionReason: s.rejectionReason,
          rejectedAt: s.rejectedAt,
          rejectedBy: s.rejectedBy,
          overdueSince: s.overdueSince,
          bookingsPausedAt: s.bookingsPausedAt,
          paidAt: s.paidAt,
          paidBy: s.paidBy,
        },
      });
      if (moved.count !== 1) return false;
      await this.audit.append(this.tx.client, audit);
      await this.outbox.append(this.tx.client, statement.pullEvents());
      return true;
    });
  }

  async linesOf(statementId: string): Promise<StatementLineRecord[]> {
    const rows = await this.tx.client.adminFeeStatementLine.findMany({ where: { statementId }, orderBy: { position: 'asc' } });
    return rows.map((r) => ({ kind: r.kind, bookingId: r.bookingId, reportId: r.reportId, reference: r.reference, title: r.title, amount: r.amount, waived: r.waived, at: r.at }));
  }

  async ofOrg(orgId: string, limit: number) {
    return (await this.tx.client.adminFeeStatement.findMany({ where: { orgId }, orderBy: NEWEST_FIRST, take: limit })).map(toStatement);
  }

  async lockOrg(orgId: string) {
    await this.tx.client.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`billing.statements:${orgId}`}, 0))`;
  }

  async pausesBookings(orgId: string) {
    return (await this.tx.client.adminFeeStatement.count({ where: { orgId, bookingsPausedAt: { not: null }, OR: PAUSABLE } })) > 0;
  }

  async open() {
    return (await this.tx.client.adminFeeStatement.findMany({ where: { OR: [{ status: 'due' }, ...PAUSABLE] }, orderBy: { issuedAt: 'asc' } })).map(toStatement);
  }

  async list(filter: { status?: StatementStatus; month?: string }, limit: number) {
    const rows = await this.tx.client.adminFeeStatement.findMany({
      where: { ...(filter.status && { status: filter.status }), ...(filter.month && { month: filter.month }) },
      orderBy: NEWEST_FIRST,
      take: limit,
    });
    return rows.map(toStatement);
  }
}

/**
 * One row per month in `billing.statement_counters`. The upsert locks the month's row until the
 * statement's transaction commits, so numbers come out in order, without gaps or repeats.
 */
@Injectable()
export class PrismaStatementReferences implements StatementReferences {
  constructor(private readonly tx: PrismaTransactions) {}

  async next(month: string) {
    if (!this.tx.transaction) throw new Error('Take a statement reference inside a unit of work');
    const [row] = await this.tx.client.$queryRaw<{ last: number }[]>`
      INSERT INTO billing.statement_counters (month, last) VALUES (${month}, 1)
      ON CONFLICT (month) DO UPDATE SET last = billing.statement_counters.last + 1
      RETURNING last`;
    return row!.last;
  }
}

/** billing.admin_fee_entries by completion time. */
@Injectable()
export class PrismaAdminFeeEntries implements AdminFeeEntries {
  constructor(private readonly tx: PrismaTransactions) {}

  completedIn(from: Date, to: Date) {
    return this.tx.client.adminFeeEntry.findMany({
      where: { completedAt: { gte: from, lt: to } },
      select: { bookingId: true, orgId: true, amount: true, waived: true, completedAt: true },
      orderBy: { completedAt: 'asc' },
    });
  }
}
