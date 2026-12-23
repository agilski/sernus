import type { AdminReportFilter, PaymentProof, ReportThread } from '@sernus/contracts';
import type {
  RefundRequestRepository,
  ReportFiles,
  ReportFileSubject,
  ReportMessageRecord,
  ReportReferences,
  ReportRepository,
  ReportWrite,
  SupportBilling,
  SupportBookings,
  SupportChats,
  SupportProviders,
  SupportTimerJob,
  SupportTimerQueue,
} from '../../src/modules/support/application/ports/support.ports.js';
import { Report } from '../../src/modules/support/domain/report.js';
import { RefundRequest } from '../../src/modules/support/domain/refund-request.js';
import type { AdminAuditLog, AdminAuditRecord } from '../../src/shared/application/admin-audit.port.js';
import type { DomainEvent } from '../../src/shared/domain/domain-event.js';

/** Reports as snapshots, their messages, the events written and the admin log entries. */
export class InMemoryReports implements ReportRepository {
  rows = new Map<string, Report>();
  messageRows: ReportMessageRecord[] = [];
  events: DomainEvent<string, unknown>[] = [];
  audit: AdminAuditRecord[] = [];

  async create(report: Report, write?: ReportWrite) {
    const s = report.snapshot();
    const taken = [...this.rows.values()].some((r) => {
      const o = r.snapshot();
      return (s.openKey !== null && o.openKey === s.openKey) || (s.paymentId !== null && o.paymentId === s.paymentId);
    });
    if (taken) return false;
    this.rows.set(s.id, Report.restore(s));
    this.written(report, write);
    return true;
  }
  async get(id: string) {
    const row = this.rows.get(id);
    return row ? Report.restore(row.snapshot()) : null;
  }
  async save(report: Report, seenVersion: number, write?: ReportWrite) {
    const s = report.snapshot();
    if (this.rows.get(s.id)?.snapshot().version !== seenVersion) return false;
    this.rows.set(s.id, Report.restore(s));
    this.written(report, write);
    return true;
  }
  async openByKey(openKey: string) {
    const row = this.all().find((r) => r.snapshot().openKey === openKey);
    return row ?? null;
  }
  async openHelpCount(reporterId: string) {
    return this.all().filter((r) => {
      const s = r.snapshot();
      return s.reporterId === reporterId && s.subject.kind === 'none' && s.status !== 'resolved';
    }).length;
  }
  async sentBy(reporterId: string, limit: number) {
    return this.newest((s) => s.reporterId === reporterId, limit);
  }
  async askedOf(counterpart: { customerId: string } | { orgId: string }, limit: number) {
    return this.newest(
      (s) => s.counterpartAsked && ('customerId' in counterpart ? s.side === 'provider' && s.customerId === counterpart.customerId : s.side === 'customer' && s.orgId === counterpart.orgId),
      limit,
    );
  }
  async sentByBusiness(orgId: string, limit: number) {
    return this.newest((s) => s.side === 'provider' && s.orgId === orgId, limit);
  }
  async list(filter: AdminReportFilter, limit: number, onlyIds?: readonly string[]) {
    const rows = this.all().filter((r) => {
      const s = r.snapshot();
      if (onlyIds && !onlyIds.includes(s.id)) return false;
      return filter.status === 'open' ? s.status !== 'resolved' : s.status === filter.status;
    });
    const order = filter.status === 'resolved' ? -1 : 1;
    return rows.sort((a, b) => order * (a.snapshot().sentAt.getTime() - b.snapshot().sentAt.getTime())).slice(0, limit);
  }
  async messages(reportId: string, thread?: ReportThread) {
    return this.messageRows.filter((m) => m.reportId === reportId && (!thread || m.thread === thread));
  }

  private all() {
    return [...this.rows.values()].map((r) => Report.restore(r.snapshot()));
  }
  private newest(match: (s: ReturnType<Report['snapshot']>) => boolean, limit: number) {
    return this.all()
      .filter((r) => match(r.snapshot()))
      .sort((a, b) => b.snapshot().sentAt.getTime() - a.snapshot().sentAt.getTime())
      .slice(0, limit);
  }
  private written(report: Report, write?: ReportWrite) {
    this.events.push(...report.pullEvents());
    if (write?.message) this.messageRows.push(write.message);
    if (write?.audit) this.audit.push(...write.audit);
  }
}

export class InMemoryRefundRequests implements RefundRequestRepository {
  rows = new Map<string, RefundRequest>();
  events: DomainEvent<string, unknown>[] = [];

  async create(request: RefundRequest) {
    const s = request.snapshot();
    if (await this.ofReport(s.reportId)) throw new Error('duplicate refund request');
    this.rows.set(s.id, RefundRequest.restore(s));
    this.events.push(...request.pullEvents());
  }
  async get(id: string) {
    const row = this.rows.get(id);
    return row ? RefundRequest.restore(row.snapshot()) : null;
  }
  async ofReport(reportId: string) {
    const row = [...this.rows.values()].find((r) => r.snapshot().reportId === reportId);
    return row ? RefundRequest.restore(row.snapshot()) : null;
  }
  async ofReports(reportIds: readonly string[]) {
    const out = new Map<string, RefundRequest>();
    for (const r of this.rows.values()) if (reportIds.includes(r.snapshot().reportId)) out.set(r.snapshot().reportId, RefundRequest.restore(r.snapshot()));
    return out;
  }
  async missedReportIds() {
    return [...this.rows.values()].filter((r) => r.snapshot().status === 'missed').map((r) => r.snapshot().reportId);
  }
  async save(request: RefundRequest, expected: string) {
    const s = request.snapshot();
    if (this.rows.get(s.id)?.snapshot().status !== expected) return false;
    this.rows.set(s.id, RefundRequest.restore(s));
    this.events.push(...request.pullEvents());
    return true;
  }
}

export class FakeReportReferences implements ReportReferences {
  counters = new Map<string, number>();
  async next(month: string) {
    const n = (this.counters.get(month) ?? 0) + 1;
    this.counters.set(month, n);
    return n;
  }
}

type BookingRow = NonNullable<Awaited<ReturnType<SupportBookings['get']>>>;

export class FakeSupportBookings implements SupportBookings {
  rows = new Map<string, BookingRow>();
  /** `${userId}:${bookingId}` of operators on a job. */
  onTheJob = new Set<string>();

  add(row: Partial<BookingRow> & Pick<BookingRow, 'id' | 'orgId' | 'customerId'>) {
    this.rows.set(row.id, { referenceNo: 'SRN-2701-0001', type: 'standard', status: 'completed', endedAt: null, ...row });
  }
  async get(bookingId: string) {
    return this.rows.get(bookingId) ?? null;
  }
  async referencesOf(bookingIds: readonly string[]) {
    return new Map(bookingIds.flatMap((id) => (this.rows.has(id) ? [[id, this.rows.get(id)!.referenceNo] as const] : [])));
  }
  async isOnTheJob(member: { userId: string }, bookingId: string) {
    return this.onTheJob.has(`${member.userId}:${bookingId}`);
  }
}

type Line = Awaited<ReturnType<SupportChats['transcript']>>[number];

export class FakeSupportChats implements SupportChats {
  threads = new Map<string, { id: string; customerId: string; orgId: string }>();
  lines = new Map<string, Line[]>();

  async thread(threadId: string) {
    return this.threads.get(threadId) ?? null;
  }
  async threadOf(customerId: string, orgId: string) {
    return [...this.threads.values()].find((t) => t.customerId === customerId && t.orgId === orgId)?.id ?? null;
  }
  async transcript(threadId: string) {
    return this.lines.get(threadId) ?? [];
  }
}

export class FakeSupportProviders implements SupportProviders {
  orgs = new Map<string, { name: string; timeZone: string }>();
  staff = new Map<string, string>();

  async exists(orgId: string) {
    return this.orgs.has(orgId);
  }
  async namesOf(orgIds: readonly string[]) {
    return new Map(orgIds.map((id) => [id, this.orgs.get(id)?.name ?? null]));
  }
  async timeZoneOf(orgId: string) {
    return this.orgs.get(orgId)?.timeZone ?? 'Asia/Jakarta';
  }
  async staffNames(userIds: readonly string[]) {
    return new Map(userIds.map((id) => [id, this.staff.get(id) ?? null]));
  }
}

type Facts = NonNullable<Awaited<ReturnType<SupportBilling['facts']>>>;

export class FakeSupportBilling implements SupportBilling {
  facts_ = new Map<string, Facts>();
  calls: { action: 'askToPay' | 'markReceived' | 'reopenInvoice'; bookingId: string; paymentId?: string | null }[] = [];

  set(bookingId: string, facts: Partial<Facts>) {
    this.facts_.set(bookingId, { invoiceStatus: 'issued', amountDue: 100_000, payments: [], canReopenInvoice: false, customerDidntPayOpensAt: null, paymentProblemOpensAt: null, ...facts });
  }
  async facts(bookingId: string) {
    return this.facts_.get(bookingId) ?? null;
  }
  async askToPay(bookingId: string, _adminId: string, paymentId: string | null) {
    this.calls.push({ action: 'askToPay', bookingId, paymentId });
  }
  async markReceived(bookingId: string, _adminId: string, paymentId: string | null) {
    this.calls.push({ action: 'markReceived', bookingId, paymentId });
  }
  async reopenInvoice(bookingId: string) {
    this.calls.push({ action: 'reopenInvoice', bookingId });
  }
}

/** Attaches any file not used yet, except ids in `bad`. */
export class FakeReportFiles implements ReportFiles {
  attached = new Map<string, { type: ReportFileSubject; id: string; by: string }>();
  bad = new Set<string>();

  async attach(mediaIds: readonly string[], by: string, subject: { type: ReportFileSubject; id: string }) {
    if (mediaIds.some((m) => this.bad.has(m) || this.attached.has(m))) return false;
    for (const m of mediaIds) this.attached.set(m, { ...subject, by });
    return true;
  }
  async filesOf(type: ReportFileSubject, subjectIds: readonly string[]) {
    const out = new Map<string, PaymentProof[]>();
    for (const [mediaId, a] of this.attached) {
      if (a.type !== type || !subjectIds.includes(a.id)) continue;
      out.set(a.id, [...(out.get(a.id) ?? []), { id: mediaId, status: 'ready', url: `https://files.test/${mediaId}`, thumbnailUrl: null, urlExpiresAt: null }]);
    }
    return out;
  }
}

export class FakeSupportTimerQueue implements SupportTimerQueue {
  jobs: { job: SupportTimerJob; at: Date }[] = [];
  removed: SupportTimerJob[] = [];

  async add(job: SupportTimerJob, at: Date) {
    this.jobs.push({ job, at });
  }
  async remove(job: SupportTimerJob) {
    this.removed.push(job);
  }
}

export class FakeAdminAuditLog implements AdminAuditLog {
  entries: AdminAuditRecord[] = [];
  async record(entry: AdminAuditRecord) {
    this.entries.push(entry);
  }
}
