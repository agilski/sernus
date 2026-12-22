import { Injectable } from '@nestjs/common';
import type { AdminReportFilter, ReportReason, ReportThread } from '@sernus/contracts';
import type { Prisma } from '../../../generated/prisma/client.js';
import { AdminAuditWriter } from '../../../shared/infrastructure/admin-audit/admin-audit.writer.js';
import { OutboxWriter } from '../../../shared/infrastructure/outbox/outbox.writer.js';
import { PrismaTransactions } from '../../../shared/infrastructure/prisma/prisma-transactions.js';
import type {
  RefundRequestRepository,
  ReportMessageRecord,
  ReportReferences,
  ReportRepository,
  ReportWrite,
} from '../application/ports/support.ports.js';
import { RefundRequest } from '../domain/refund-request.js';
import { Report, type Subject } from '../domain/report.js';

type ReportRow = Prisma.ReportGetPayload<object>;
type RefundRow = Prisma.ReportRefundGetPayload<object>;

const subjectOf = (r: ReportRow): Subject =>
  r.subjectKind === 'booking' ? { kind: 'booking', bookingId: r.bookingId! } : r.subjectKind === 'chat' ? { kind: 'chat', threadId: r.threadId! } : r.subjectKind === 'provider' ? { kind: 'provider', orgId: r.orgId! } : { kind: 'none' };

const toReport = (r: ReportRow) =>
  Report.restore({
    id: r.id,
    reference: r.reference,
    reporterId: r.reporterId,
    side: r.reporterSide,
    subject: subjectOf(r),
    orgId: r.orgId,
    customerId: r.customerId,
    paymentId: r.paymentId,
    reason: r.reason as ReportReason,
    text: r.text,
    status: r.status,
    counterpartAsked: r.counterpartAsked,
    version: r.version,
    sentAt: r.sentAt,
    resolvedAt: r.resolvedAt,
    resolvedBy: r.resolvedBy,
    resolution: r.resolution,
    openKey: r.openKey,
  });

const toMessage = (m: Prisma.ReportMessageGetPayload<object>): ReportMessageRecord => ({
  id: m.id,
  reportId: m.reportId,
  thread: m.thread,
  author: m.author as ReportMessageRecord['author'],
  authorId: m.authorId,
  text: m.text,
  createdAt: m.createdAt,
});

/**
 * support.reports and support.report_messages (13.1). A write commits with its message, its admin
 * log entries and its events (outbox), in the caller's unit of work.
 */
@Injectable()
export class PrismaReportRepository implements ReportRepository {
  constructor(
    private readonly tx: PrismaTransactions,
    private readonly outbox: OutboxWriter,
    private readonly audit: AdminAuditWriter,
  ) {}

  async create(report: Report, write?: ReportWrite) {
    const s = report.snapshot();
    return this.tx.run(async () => {
      // ON CONFLICT DO NOTHING: a taken open key or payment leaves the transaction usable (a unique violation would abort it).
      const { count } = await this.tx.client.report.createMany({
        data: [
          {
            id: s.id,
            reference: s.reference,
            reporterId: s.reporterId,
            reporterSide: s.side,
            orgId: s.orgId,
            subjectKind: s.subject.kind,
            bookingId: s.subject.kind === 'booking' ? s.subject.bookingId : null,
            threadId: s.subject.kind === 'chat' ? s.subject.threadId : null,
            customerId: s.customerId,
            paymentId: s.paymentId,
            openKey: s.openKey,
            reason: s.reason,
            text: s.text,
            status: s.status,
            counterpartAsked: s.counterpartAsked,
            version: s.version,
            sentAt: s.sentAt,
          },
        ],
        skipDuplicates: true,
      });
      if (count !== 1) return false;
      await this.written(report, write);
      return true;
    });
  }

  async get(id: string) {
    const row = await this.tx.client.report.findUnique({ where: { id } });
    return row ? toReport(row) : null;
  }

  async save(report: Report, seenVersion: number, write?: ReportWrite) {
    const s = report.snapshot();
    return this.tx.run(async () => {
      const moved = await this.tx.client.report.updateMany({
        where: { id: s.id, version: seenVersion },
        data: {
          status: s.status,
          counterpartAsked: s.counterpartAsked,
          version: s.version,
          resolvedAt: s.resolvedAt,
          resolvedBy: s.resolvedBy,
          resolution: s.resolution,
          openKey: s.openKey,
        },
      });
      if (moved.count !== 1) return false;
      await this.written(report, write);
      return true;
    });
  }

  async openByKey(openKey: string) {
    const row = await this.tx.client.report.findUnique({ where: { openKey } });
    return row ? toReport(row) : null;
  }

  openHelpCount(reporterId: string) {
    return this.tx.client.report.count({ where: { reporterId, subjectKind: 'none', status: { not: 'resolved' } } });
  }

  async sentBy(reporterId: string, limit: number) {
    return this.newest({ reporterId }, limit);
  }

  async askedOf(counterpart: { customerId: string } | { orgId: string }, limit: number) {
    return this.newest(
      'customerId' in counterpart
        ? { reporterSide: 'provider', customerId: counterpart.customerId, counterpartAsked: true }
        : { reporterSide: 'customer', orgId: counterpart.orgId, counterpartAsked: true },
      limit,
    );
  }

  async sentByBusiness(orgId: string, limit: number) {
    return this.newest({ reporterSide: 'provider', orgId }, limit);
  }

  async list(filter: AdminReportFilter, limit: number, onlyIds?: readonly string[]) {
    const status: Prisma.ReportWhereInput = filter.status === 'open' ? { status: { not: 'resolved' } } : { status: filter.status };
    const rows = await this.tx.client.report.findMany({
      where: { ...status, ...(onlyIds ? { id: { in: [...onlyIds] } } : {}) },
      orderBy: [{ sentAt: filter.status === 'resolved' ? 'desc' : 'asc' }, { id: 'asc' }],
      take: limit,
    });
    return rows.map(toReport);
  }

  async messages(reportId: string, thread?: ReportThread) {
    const rows = await this.tx.client.reportMessage.findMany({ where: { reportId, ...(thread ? { thread } : {}) }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    return rows.map(toMessage);
  }

  /** A message's report and thread (who may open its files). */
  async messageOf(messageId: string): Promise<{ reportId: string; thread: ReportThread } | null> {
    return this.tx.client.reportMessage.findUnique({ where: { id: messageId }, select: { reportId: true, thread: true } });
  }

  private async newest(where: Prisma.ReportWhereInput, limit: number) {
    const rows = await this.tx.client.report.findMany({ where, orderBy: [{ sentAt: 'desc' }, { id: 'desc' }], take: limit });
    return rows.map(toReport);
  }

  private async written(report: Report, write?: ReportWrite) {
    if (write?.message) await this.tx.client.reportMessage.create({ data: { ...write.message } });
    if (write?.audit) await this.audit.append(this.tx.client, write.audit);
    await this.outbox.append(this.tx.client, report.pullEvents());
  }
}

const toDate = (day: string) => new Date(`${day}T00:00:00Z`);
const toDay = (d: Date) => d.toISOString().slice(0, 10);

const toRequest = (r: RefundRow) =>
  RefundRequest.restore({
    id: r.id,
    reportId: r.reportId,
    bookingId: r.bookingId,
    orgId: r.orgId,
    customerId: r.customerId,
    amount: r.amount,
    payBy: toDay(r.payBy),
    dueAt: r.dueAt,
    timeZone: r.timeZone,
    status: r.status,
    requestedBy: r.requestedBy,
    requestedAt: r.requestedAt,
    proofMediaId: r.proofMediaId,
    paidBy: r.paidBy,
    paidAt: r.paidAt,
  });

/** support.report_refunds: what Sernus asked a provider to refund, by when, and the proof. */
@Injectable()
export class PrismaRefundRequestRepository implements RefundRequestRepository {
  constructor(
    private readonly tx: PrismaTransactions,
    private readonly outbox: OutboxWriter,
  ) {}

  async create(request: RefundRequest) {
    const s = request.snapshot();
    await this.tx.run(async () => {
      await this.tx.client.reportRefund.create({ data: { ...s, payBy: toDate(s.payBy) } });
      await this.outbox.append(this.tx.client, request.pullEvents());
    });
  }

  async get(id: string) {
    const row = await this.tx.client.reportRefund.findUnique({ where: { id } });
    return row ? toRequest(row) : null;
  }

  async ofReport(reportId: string) {
    const row = await this.tx.client.reportRefund.findUnique({ where: { reportId } });
    return row ? toRequest(row) : null;
  }

  async ofReports(reportIds: readonly string[]) {
    if (reportIds.length === 0) return new Map<string, RefundRequest>();
    const rows = await this.tx.client.reportRefund.findMany({ where: { reportId: { in: [...reportIds] } } });
    return new Map(rows.map((r) => [r.reportId, toRequest(r)]));
  }

  async missedReportIds() {
    const rows = await this.tx.client.reportRefund.findMany({ where: { status: 'missed' }, select: { reportId: true } });
    return rows.map((r) => r.reportId);
  }

  async save(request: RefundRequest, expected: string) {
    const s = request.snapshot();
    return this.tx.run(async () => {
      const moved = await this.tx.client.reportRefund.updateMany({
        where: { id: s.id, status: expected as RefundRow['status'] },
        data: { status: s.status, proofMediaId: s.proofMediaId, paidBy: s.paidBy, paidAt: s.paidAt },
      });
      if (moved.count !== 1) return false;
      await this.outbox.append(this.tx.client, request.pullEvents());
      return true;
    });
  }
}

/** One row per month in `support.report_counters`, locked until the report's transaction commits (no gaps, no repeats). */
@Injectable()
export class PrismaReportReferences implements ReportReferences {
  constructor(private readonly tx: PrismaTransactions) {}

  async next(month: string) {
    if (!this.tx.transaction) throw new Error('Take a report reference inside a unit of work');
    const [row] = await this.tx.client.$queryRaw<{ last: number }[]>`
      INSERT INTO support.report_counters (month, last) VALUES (${month}, 1)
      ON CONFLICT (month) DO UPDATE SET last = support.report_counters.last + 1
      RETURNING last`;
    return row!.last;
  }
}
