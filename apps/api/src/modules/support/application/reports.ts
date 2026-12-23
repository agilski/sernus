import { Inject, Injectable } from '@nestjs/common';
import {
  OPEN_HELP_REPORTS_MAX,
  REPORT_WINDOW_DAYS,
  type OpenReportRequest,
  type ReportAbout,
  type ReportMessage,
  type ReportRefundProofRequest,
  type ReportReplyRequest,
  type ReportSummary,
  type ReportView,
  type RefundRequestView,
} from '@sernus/contracts';
import type { MemberContext } from '../../../shared/application/access/provider-policy.js';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { UNIT_OF_WORK, type UnitOfWork } from '../../../shared/application/unit-of-work.js';
import { ConflictError, ForbiddenError, NotFoundError, RuleViolationError } from '../../../shared/domain/errors.js';
import { newId } from '../../../shared/domain/id.js';
import { Report, reportMonth, reportReference, type Subject } from '../domain/report.js';
import type { RefundRequest } from '../domain/refund-request.js';
import {
  REFUND_REQUEST_REPOSITORY,
  REPORT_FILES,
  REPORT_REFERENCES,
  REPORT_REPOSITORY,
  SUPPORT_BILLING,
  SUPPORT_BOOKINGS,
  SUPPORT_CHATS,
  SUPPORT_PROVIDERS,
  type RefundRequestRepository,
  type ReportFiles,
  type ReportMessageRecord,
  type ReportReferences,
  type ReportRepository,
  type SupportBilling,
  type SupportBookings,
  type SupportChats,
  type SupportProviders,
} from './ports/support.ports.js';

/** Who reads or writes a report: a customer, or a member of a business. */
export type ReportViewer = { kind: 'customer'; userId: string } | ({ kind: 'staff' } & MemberContext);

export type ReportRole = 'reporter' | 'counterpart';

const DAY_MS = 86_400_000;
const LIST_MAX = 100;
const isManager = (v: ReportViewer) => v.kind === 'staff' && (v.role === 'owner' || v.role === 'admin');

/**
 * Who a viewer is on a report: the reporter (a customer's own; on a business's report, the member who
 * sent it and the Owner and Admins), or the counterpart once Sernus asked them (the customer, or the
 * business's Owner and Admins). Nobody else sees it.
 */
export const roleOf = (report: Report, viewer: ReportViewer): ReportRole | null => {
  const s = report.snapshot();
  if (viewer.kind === 'customer') {
    if (s.side === 'customer') return s.reporterId === viewer.userId ? 'reporter' : null;
    return s.customerId === viewer.userId && s.counterpartAsked ? 'counterpart' : null;
  }
  if (s.orgId !== viewer.orgId) return null;
  if (s.side === 'provider') return s.reporterId === viewer.userId || isManager(viewer) ? 'reporter' : null;
  return s.counterpartAsked && isManager(viewer) ? 'counterpart' : null;
};

/**
 * Reports and disputes for customers and provider staff (13.1): send one, list mine, read my thread
 * with Sernus, reply, and (the Owner or an Admin) send the refund proof Sernus asked for.
 */
@Injectable()
export class ReportsUseCase {
  constructor(
    @Inject(REPORT_REPOSITORY) private readonly reports: ReportRepository,
    @Inject(REFUND_REQUEST_REPOSITORY) private readonly refunds: RefundRequestRepository,
    @Inject(REPORT_REFERENCES) private readonly references: ReportReferences,
    @Inject(SUPPORT_BOOKINGS) private readonly bookings: SupportBookings,
    @Inject(SUPPORT_CHATS) private readonly chats: SupportChats,
    @Inject(SUPPORT_PROVIDERS) private readonly providers: SupportProviders,
    @Inject(SUPPORT_BILLING) private readonly billing: SupportBilling,
    @Inject(REPORT_FILES) private readonly files: ReportFiles,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** C09 Report a problem; P11 Report a problem (from a job). Report sent, with its reference. */
  async open(viewer: ReportViewer, body: OpenReportRequest): Promise<ReportView> {
    const now = this.clock.now();
    const target = viewer.kind === 'customer' ? await this.customerTarget(viewer.userId, body, now) : await this.providerTarget(viewer, body, now);
    const report = await this.uow.run(async () => {
      const report = Report.open({
        id: newId(),
        reference: reportReference(now, await this.references.next(reportMonth(now))),
        reporterId: viewer.userId,
        side: viewer.kind === 'customer' ? 'customer' : 'provider',
        subject: body.subject as Subject,
        orgId: target.orgId,
        customerId: target.customerId,
        reason: body.reason,
        text: body.text,
        now,
      });
      // Counted after references.next(), which holds the month's counter row until the commit, so
      // two Help reports sent at once take turns and the second one sees the first.
      if (body.subject.kind === 'none' && (await this.reports.openHelpCount(viewer.userId)) >= OPEN_HELP_REPORTS_MAX) {
        throw new RuleViolationError('TOO_MANY_REPORTS', `At most ${OPEN_HELP_REPORTS_MAX} open reports from Help`, { max: OPEN_HELP_REPORTS_MAX });
      }
      const key = report.snapshot().openKey;
      const already = key ? await this.reports.openByKey(key) : null;
      if (already) throw open(already);
      if (!(await this.reports.create(report))) throw new RuleViolationError('REPORT_OPEN', 'You already have an open report about this');
      await this.attach(body.mediaIds, viewer.userId, 'report', report.snapshot().id);
      return report;
    });
    return this.view(report, 'reporter', viewer);
  }

  /** C09 My reports; P11 Reports: what I sent, and what Sernus asked me (or my business) about. */
  async list(viewer: ReportViewer): Promise<ReportSummary[]> {
    const lists =
      viewer.kind === 'customer'
        ? await Promise.all([this.reports.sentBy(viewer.userId, LIST_MAX), this.reports.askedOf({ customerId: viewer.userId }, LIST_MAX)])
        : isManager(viewer)
          ? await Promise.all([this.reports.sentByBusiness(viewer.orgId, LIST_MAX), this.reports.askedOf({ orgId: viewer.orgId }, LIST_MAX)])
          : [await this.reports.sentBy(viewer.userId, LIST_MAX)];
    const seen = new Set<string>();
    const mine = lists
      .flat()
      .filter((r) => !seen.has(r.snapshot().id) && seen.add(r.snapshot().id))
      .flatMap((r) => {
        const role = roleOf(r, viewer);
        return role ? [{ report: r, role }] : [];
      })
      .sort((a, b) => b.report.snapshot().sentAt.getTime() - a.report.snapshot().sentAt.getTime())
      .slice(0, LIST_MAX);
    const abouts = await this.abouts(mine.map((m) => m.report));
    return mine.map(({ report, role }) => summary(report, role, abouts.get(report.snapshot().id)!));
  }

  /** C09/P11 Report Detail: my own thread with Sernus. */
  async get(viewer: ReportViewer, reportId: string): Promise<ReportView> {
    const { report, role } = await this.readable(viewer, reportId);
    return this.view(report, role, viewer);
  }

  /** Reply to Sernus: the reporter until resolved; the counterpart once asked. */
  async reply(viewer: ReportViewer, reportId: string, body: ReportReplyRequest): Promise<ReportView> {
    const report = await this.uow.run(async () => {
      const { report, role } = await this.readable(viewer, reportId);
      const seen = report.snapshot().version;
      const now = this.clock.now();
      report.reply({ thread: role, now });
      const message: ReportMessageRecord = { id: newId(), reportId, thread: role, author: role, authorId: viewer.userId, text: body.text, createdAt: now };
      if (!(await this.reports.save(report, seen, { message }))) throw changed();
      await this.attach(body.mediaIds, viewer.userId, 'report_message', message.id);
      return { report, role };
    });
    return this.view(report.report, report.role, viewer);
  }

  /** P11 Refund requested: the Owner or an Admin sends the transfer proof (their own `payment_proof`). */
  async refundProof(member: MemberContext, reportId: string, body: ReportRefundProofRequest): Promise<ReportView> {
    const viewer: ReportViewer = { kind: 'staff', ...member };
    const report = await this.uow.run(async () => {
      const { report, role } = await this.readable(viewer, reportId);
      if (role !== 'counterpart') throw notFound();
      const request = await this.refunds.ofReport(reportId);
      if (!request) throw new RuleViolationError('NO_REFUND_REQUEST', 'Sernus hasn’t asked for a refund on this report');
      const expected = request.snapshot().status;
      const now = this.clock.now();
      request.record({ by: member.userId, role: member.role, proofMediaId: body.proofMediaId, now });
      if (!(await this.refunds.save(request, expected))) throw changed();
      if (!(await this.files.attach([body.proofMediaId], member.userId, { type: 'report_refund', id: request.snapshot().id }))) throw invalidFile();
      const seen = report.snapshot().version;
      report.backToSernus({ now });
      if (!(await this.reports.save(report, seen))) throw changed();
      return report;
    });
    return this.view(report, 'counterpart', viewer);
  }

  private async customerTarget(userId: string, body: OpenReportRequest, now: Date): Promise<{ orgId: string | null; customerId: null }> {
    const s = body.subject;
    if (s.kind === 'booking') {
      const booking = await this.bookings.get(s.bookingId);
      if (!booking || booking.customerId !== userId) throw new NotFoundError('No such booking');
      this.inWindow(booking.endedAt, now);
      if (body.reason === 'payment_problem') await this.unlocked(booking.id, 'paymentProblemOpensAt', now);
      return { orgId: booking.orgId, customerId: null };
    }
    if (s.kind === 'chat') {
      const thread = await this.chats.thread(s.threadId);
      if (!thread || thread.customerId !== userId) throw new NotFoundError('No such chat');
      return { orgId: thread.orgId, customerId: null };
    }
    if (s.kind === 'provider') {
      if (!(await this.providers.exists(s.orgId))) throw new NotFoundError('No such provider');
      return { orgId: s.orgId, customerId: null };
    }
    return { orgId: null, customerId: null };
  }

  private async providerTarget(member: MemberContext, body: OpenReportRequest, now: Date): Promise<{ orgId: string; customerId: string }> {
    if (body.subject.kind !== 'booking') throw new RuleViolationError('REASON_NOT_ALLOWED', 'A business reports one of its jobs');
    const booking = await this.bookings.get(body.subject.bookingId);
    if (!booking || booking.orgId !== member.orgId) throw new NotFoundError('No such booking');
    const manager = member.role === 'owner' || member.role === 'admin';
    if (!manager && !(await this.bookings.isOnTheJob(member, booking.id))) throw new NotFoundError('No such booking');
    this.inWindow(booking.endedAt, now);
    if (body.reason === 'customer_didnt_pay') await this.unlocked(booking.id, 'customerDidntPayOpensAt', now);
    if (body.reason === 'wrong_invoice') {
      if (!manager) throw new ForbiddenError('Only the Owner or an Admin reports a wrong invoice');
      if (!(await this.billing.facts(booking.id))?.canReopenInvoice) throw new RuleViolationError('INVOICE_NOT_REOPENABLE', 'Only a sent invoice with no payment can be reopened, once');
    }
    return { orgId: booking.orgId, customerId: booking.customerId };
  }

  private inWindow(endedAt: Date | null, now: Date): void {
    if (endedAt && now.getTime() - endedAt.getTime() > REPORT_WINDOW_DAYS * DAY_MS) {
      throw new RuleViolationError('REPORT_WINDOW_CLOSED', `A booking can be reported up to ${REPORT_WINDOW_DAYS} days after it ended; use Help`, { days: REPORT_WINDOW_DAYS });
    }
  }

  /** The payment reports open only after their times (9.3): Customer didn't pay +5 h, a payment problem +3 h. */
  private async unlocked(bookingId: string, which: 'customerDidntPayOpensAt' | 'paymentProblemOpensAt', now: Date): Promise<void> {
    const opensAt = (await this.billing.facts(bookingId))?.[which] ?? null;
    if (!opensAt || opensAt > now) throw new RuleViolationError('NOT_YET', 'This report isn’t open yet', { opensAt: opensAt?.toISOString() ?? null });
  }

  private async attach(mediaIds: readonly string[], by: string, type: 'report' | 'report_message', id: string): Promise<void> {
    if (mediaIds.length > 0 && !(await this.files.attach(mediaIds, by, { type, id }))) throw invalidFile();
  }

  private async readable(viewer: ReportViewer, reportId: string): Promise<{ report: Report; role: ReportRole }> {
    const report = await this.reports.get(reportId);
    const role = report ? roleOf(report, viewer) : null;
    if (!report || !role) throw notFound();
    return { report, role };
  }

  private async view(report: Report, role: ReportRole, _viewer: ReportViewer): Promise<ReportView> {
    const s = report.snapshot();
    const [about, messages, request, reportFiles] = await Promise.all([
      this.abouts([report]).then((m) => m.get(s.id)!),
      this.reports.messages(s.id, role),
      this.refunds.ofReport(s.id),
      this.files.filesOf('report', [s.id]),
    ]);
    const messageFiles = await this.files.filesOf('report_message', messages.map((m) => m.id));
    const showOwn = role === 'reporter' || s.reason === 'cash_not_received';
    return {
      ...summary(report, role, about),
      text: showOwn && s.text ? s.text : null,
      files: showOwn ? (reportFiles.get(s.id) ?? []) : [],
      messages: messages.map((m): ReportMessage => ({ id: m.id, from: m.author, text: m.text, files: messageFiles.get(m.id) ?? [], at: m.createdAt.toISOString() })),
      refundRequest: request ? await refundView(request, this.files) : null,
      resolvedAt: s.resolvedAt?.toISOString() ?? null,
      resolution: s.resolution,
      canReply: s.status !== 'resolved' && (role === 'reporter' || s.counterpartAsked),
    };
  }

  private async abouts(reports: readonly Report[]): Promise<Map<string, ReportAbout>> {
    return aboutsOf(reports, this.bookings, this.providers);
  }
}

/** What each report is about, with the booking reference and the business name looked up. */
export async function aboutsOf(reports: readonly Report[], bookings: SupportBookings, providers: SupportProviders): Promise<Map<string, ReportAbout>> {
  const snaps = reports.map((r) => r.snapshot());
  const bookingIds = snaps.flatMap((s) => (s.subject.kind === 'booking' ? [s.subject.bookingId] : []));
  const orgIds = snaps.flatMap((s) => (s.orgId ? [s.orgId] : []));
  const [refs, names] = await Promise.all([bookings.referencesOf(bookingIds), providers.namesOf([...new Set(orgIds)])]);
  return new Map(
    snaps.map((s) => [
      s.id,
      {
        kind: s.subject.kind,
        bookingId: s.subject.kind === 'booking' ? s.subject.bookingId : null,
        referenceNo: s.subject.kind === 'booking' ? (refs.get(s.subject.bookingId) ?? null) : null,
        threadId: s.subject.kind === 'chat' ? s.subject.threadId : null,
        orgId: s.orgId,
        businessName: s.orgId ? (names.get(s.orgId) ?? null) : null,
      },
    ]),
  );
}

export async function refundView(request: RefundRequest, files: ReportFiles): Promise<RefundRequestView> {
  const r = request.snapshot();
  const proof = r.proofMediaId ? ((await files.filesOf('report_refund', [r.id])).get(r.id)?.find((f) => f.id === r.proofMediaId) ?? null) : null;
  return { status: r.status, amount: r.amount, payBy: r.payBy, dueAt: r.dueAt.toISOString(), proof, paidAt: r.paidAt?.toISOString() ?? null };
}

const summary = (report: Report, role: ReportRole, about: ReportAbout): ReportSummary => {
  const s = report.snapshot();
  return { id: s.id, reference: s.reference, reason: s.reason, status: s.status, about, sentAt: s.sentAt.toISOString(), role };
};

const open = (already: Report) => new RuleViolationError('REPORT_OPEN', 'You already have an open report about this', { reportId: already.snapshot().id, reference: already.snapshot().reference });
const notFound = () => new NotFoundError('No such report');
const changed = () => new ConflictError('This report was just updated');
const invalidFile = () => new RuleViolationError('INVALID_FILE', 'Upload the file again: this one can’t be used');
