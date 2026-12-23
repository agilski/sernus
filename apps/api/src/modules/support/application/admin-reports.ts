import { Inject, Injectable } from '@nestjs/common';
import type {
  AdminChatLine,
  AdminPaymentAction,
  AdminRefundRequest,
  AdminReportChat,
  AdminReportFilter,
  AdminReportMessageRequest,
  AdminReportSummary,
  AdminReportVersion,
  AdminReportView,
  AdminResolveRequest,
  AdminSernusRefundRequest,
} from '@sernus/contracts';
import { ADMIN_AUDIT_LOG, type AdminAuditLog, type AdminAuditRecord } from '../../../shared/application/admin-audit.port.js';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { UNIT_OF_WORK, type UnitOfWork } from '../../../shared/application/unit-of-work.js';
import { ConflictError, NotFoundError, RuleViolationError } from '../../../shared/domain/errors.js';
import { newId } from '../../../shared/domain/id.js';
import { Report, reportMonth, reportReference } from '../domain/report.js';
import { RefundRequest, refundRequestTimes } from '../domain/refund-request.js';
import {
  REFUND_REQUEST_REPOSITORY,
  REPORT_FILES,
  REPORT_REFERENCES,
  REPORT_REPOSITORY,
  SUPPORT_BILLING,
  SUPPORT_BOOKINGS,
  SUPPORT_CHATS,
  SUPPORT_PROVIDERS,
  SUPPORT_TIMER_QUEUE,
  type RefundRequestRepository,
  type ReportFiles,
  type ReportMessageRecord,
  type ReportReferences,
  type ReportRepository,
  type SupportBilling,
  type SupportBookings,
  type SupportChats,
  type SupportProviders,
  type SupportTimerJob,
  type SupportTimerQueue,
} from './ports/support.ports.js';
import { aboutsOf, refundView } from './reports.js';

const LIST_MAX = 200;

/**
 * Sernus admin on reports (S01 Reports, 13.1): the queue, a report with both threads, the booking's
 * chat (chats are visible only inside a report), and the actions. Every action names the version it
 * saw and is written to the admin log in the same transaction.
 */
@Injectable()
export class AdminReportsUseCase {
  constructor(
    @Inject(REPORT_REPOSITORY) private readonly reports: ReportRepository,
    @Inject(REFUND_REQUEST_REPOSITORY) private readonly refunds: RefundRequestRepository,
    @Inject(SUPPORT_BOOKINGS) private readonly bookings: SupportBookings,
    @Inject(SUPPORT_CHATS) private readonly chats: SupportChats,
    @Inject(SUPPORT_PROVIDERS) private readonly providers: SupportProviders,
    @Inject(SUPPORT_BILLING) private readonly billing: SupportBilling,
    @Inject(REPORT_FILES) private readonly files: ReportFiles,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    @Inject(ADMIN_AUDIT_LOG) private readonly auditLog: AdminAuditLog,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async list(filter: AdminReportFilter): Promise<AdminReportSummary[]> {
    const only = filter.missed ? await this.refunds.missedReportIds() : undefined;
    const reports = await this.reports.list(filter, LIST_MAX, only);
    const [abouts, requests] = await Promise.all([aboutsOf(reports, this.bookings, this.providers), this.refunds.ofReports(reports.map((r) => r.snapshot().id))]);
    return reports.map((r) => this.summary(r, abouts.get(r.snapshot().id)!, requests.get(r.snapshot().id)?.snapshot().status ?? null));
  }

  async get(reportId: string): Promise<AdminReportView> {
    const report = await this.found(reportId);
    const s = report.snapshot();
    const [abouts, messages, request, reportFiles] = await Promise.all([
      aboutsOf([report], this.bookings, this.providers),
      this.reports.messages(s.id),
      this.refunds.ofReport(s.id),
      this.files.filesOf('report', [s.id]),
    ]);
    const messageFiles = await this.files.filesOf('report_message', messages.map((m) => m.id));
    const bookingId = s.subject.kind === 'booking' ? s.subject.bookingId : null;
    const facts = bookingId ? await this.billing.facts(bookingId) : null;
    return {
      ...this.summary(report, abouts.get(s.id)!, request?.snapshot().status ?? null),
      version: s.version,
      reporterId: s.reporterId,
      counterpart: report.counterpart(),
      counterpartAsked: s.counterpartAsked,
      text: s.text,
      files: reportFiles.get(s.id) ?? [],
      messages: messages.map((m) => ({ id: m.id, thread: m.thread, from: m.author, text: m.text, files: messageFiles.get(m.id) ?? [], at: m.createdAt.toISOString() })),
      refundRequest: request ? await refundView(request, this.files) : null,
      payment: facts
        ? {
            invoiceStatus: facts.invoiceStatus,
            amountDue: facts.amountDue,
            payments: facts.payments.map((p) => ({ ...p, submittedAt: p.submittedAt.toISOString(), decidedAt: p.decidedAt?.toISOString() ?? null })),
            canReopenInvoice: facts.canReopenInvoice,
          }
        : null,
      resolvedAt: s.resolvedAt?.toISOString() ?? null,
      resolution: s.resolution,
    };
  }

  /** The chat between the customer and the business (the reported thread, or the booking's). Reading it is logged. */
  async chat(adminId: string, reportId: string): Promise<AdminReportChat> {
    const s = (await this.found(reportId)).snapshot();
    let threadId: string | null = s.subject.kind === 'chat' ? s.subject.threadId : null;
    if (!threadId && s.subject.kind === 'booking' && s.orgId) {
      const booking = await this.bookings.get(s.subject.bookingId);
      threadId = booking ? await this.chats.threadOf(booking.customerId, booking.orgId) : null;
    }
    if (!threadId) return { threadId: null, lines: [] };
    const rows = await this.chats.transcript(threadId);
    const names = await this.providers.staffNames([...new Set(rows.flatMap((r) => (r.senderId && r.senderRole && r.senderRole !== 'customer' ? [r.senderId] : [])))]);
    await this.auditLog.record({ adminId, action: 'report.chat_read', targetType: 'report', targetId: s.id, details: { threadId }, at: this.clock.now() });
    return {
      threadId,
      lines: rows.map(
        (r): AdminChatLine => ({
          id: r.id,
          from: r.senderRole === null ? 'system' : r.senderRole === 'customer' ? 'customer' : 'provider',
          senderName: r.senderId && r.senderRole && r.senderRole !== 'customer' ? (names.get(r.senderId) ?? null) : null,
          text: r.body,
          photoCount: r.hasPhoto ? 1 : 0,
          at: r.sentAt.toISOString(),
        }),
      ),
    };
  }

  review(adminId: string, reportId: string, body: AdminReportVersion): Promise<AdminReportView> {
    return this.act(adminId, reportId, body.version, 'report.reviewing', async (report, now) => {
      report.review({ now });
      return {};
    });
  }

  /** A message to the reporter, or to the counterpart (the first one asks them to act). */
  message(adminId: string, reportId: string, body: AdminReportMessageRequest): Promise<AdminReportView> {
    return this.act(adminId, reportId, body.version, body.to === 'counterpart' ? 'report.counterpart_messaged' : 'report.reporter_messaged', async (report, now) => {
      report.message({ thread: body.to, now });
      const message: ReportMessageRecord = { id: newId(), reportId, thread: body.to, author: 'sernus', authorId: adminId, text: body.text, createdAt: now };
      return { message, after: () => this.attach(body.mediaIds, adminId, message.id) };
    });
  }

  /** RP-03: ask the provider to refund the customer by a date (the text goes to the provider's thread). */
  requestRefund(adminId: string, reportId: string, body: AdminRefundRequest): Promise<AdminReportView> {
    return this.act(adminId, reportId, body.version, 'report.refund_requested', async (report, now) => {
      const s = report.snapshot();
      if (await this.refunds.ofReport(reportId)) throw new RuleViolationError('REFUND_REQUESTED', 'A refund was already asked on this report');
      report.refundRequested({ now });
      if (s.subject.kind !== 'booking' || !s.orgId) throw new RuleViolationError('NO_REFUND_REQUEST', 'A refund is asked only on a customer’s booking report');
      const request = RefundRequest.request({ id: newId(), reportId, bookingId: s.subject.bookingId, orgId: s.orgId, customerId: s.reporterId, amount: body.amount, payBy: body.payBy, timeZone: await this.providers.timeZoneOf(s.orgId), by: adminId, now });
      await this.refunds.create(request);
      const message: ReportMessageRecord = { id: newId(), reportId, thread: 'counterpart', author: 'sernus', authorId: adminId, text: body.text, createdAt: now };
      return { message, details: { amount: body.amount, payBy: body.payBy } };
    });
  }

  /** RP-04: after a missed date Sernus refunded the customer itself (its own proof; onto the provider's next statement). */
  sernusRefund(adminId: string, reportId: string, body: AdminSernusRefundRequest): Promise<AdminReportView> {
    return this.act(adminId, reportId, body.version, 'report.sernus_refunded', async (report, now) => {
      const request = await this.refunds.ofReport(reportId);
      if (!request) throw new RuleViolationError('NO_REFUND_REQUEST', 'No refund was asked on this report');
      request.paidBySernus({ by: adminId, proofMediaId: body.proofMediaId, now });
      if (!(await this.refunds.save(request, 'missed'))) throw changed();
      if (!(await this.files.attach([body.proofMediaId], adminId, { type: 'report_refund', id: request.snapshot().id }))) throw invalidFile();
      report.touched({ now });
      return { details: { amount: request.snapshot().amount } };
    });
  }

  /** Payment cases: ask the customer to pay by transfer or QRIS, or mark the payment received; only on the payment Sernus looked at. */
  payment(adminId: string, reportId: string, body: AdminPaymentAction): Promise<AdminReportView> {
    return this.act(adminId, reportId, body.version, `report.${body.action}`, async (report, now) => {
      report.paymentAction({ action: body.action, now });
      const s = report.snapshot();
      if (s.subject.kind !== 'booking') throw new RuleViolationError('NOT_PAYMENT_CASE', 'Only a payment report can change the payment');
      if (body.action === 'ask_to_pay') await this.billing.askToPay(s.subject.bookingId, adminId, body.paymentId);
      else await this.billing.markReceived(s.subject.bookingId, adminId, body.paymentId);
      return { details: { paymentId: body.paymentId } };
    });
  }

  /** A wrong final invoice: back to a draft (once, before any payment); the customer is told. */
  reopenInvoice(adminId: string, reportId: string, body: AdminReportVersion): Promise<AdminReportView> {
    return this.act(adminId, reportId, body.version, 'report.invoice_reopened', async (report, now) => {
      const s = report.snapshot();
      if (s.reason !== 'wrong_invoice' || s.subject.kind !== 'booking') throw new RuleViolationError('NOT_WRONG_INVOICE', 'Only a wrong invoice report reopens the invoice');
      report.touched({ now });
      await this.billing.reopenInvoice(s.subject.bookingId);
      return {};
    });
  }

  resolve(adminId: string, reportId: string, body: AdminResolveRequest): Promise<AdminReportView> {
    return this.act(adminId, reportId, body.version, 'report.resolved', async (report, now) => {
      report.resolve({ by: adminId, note: body.note, now });
      return {};
    });
  }

  private async act(
    adminId: string,
    reportId: string,
    version: number,
    action: string,
    change: (report: Report, now: Date) => Promise<{ message?: ReportMessageRecord; details?: AdminAuditRecord['details']; after?: () => Promise<void> }>,
  ): Promise<AdminReportView> {
    await this.uow.run(async () => {
      const report = await this.found(reportId);
      if (report.snapshot().version !== version) throw changed();
      const now = this.clock.now();
      const { message, details, after } = await change(report, now);
      const audit: AdminAuditRecord[] = [{ adminId, action, targetType: 'report', targetId: reportId, details: details ?? {}, at: now }];
      if (!(await this.reports.save(report, version, { message, audit }))) throw changed();
      await after?.();
    });
    return this.get(reportId);
  }

  private async attach(mediaIds: readonly string[], by: string, messageId: string): Promise<void> {
    if (mediaIds.length > 0 && !(await this.files.attach(mediaIds, by, { type: 'report_message', id: messageId }))) throw invalidFile();
  }

  private async found(reportId: string): Promise<Report> {
    const report = await this.reports.get(reportId);
    if (!report) throw new NotFoundError('No such report');
    return report;
  }

  private summary(report: Report, about: AdminReportSummary['about'], refundStatus: AdminReportSummary['refundStatus']): AdminReportSummary {
    const s = report.snapshot();
    return { id: s.id, reference: s.reference, reason: s.reason, status: s.status, reporterSide: s.side, about, sentAt: s.sentAt.toISOString(), refundStatus };
  }
}

/**
 * Reports nobody types: billing's cash "Not received" (by the member who did the job, once per payment,
 * the customer in it from the start) and booking's "Technician didn't come" (the customer's no-show
 * report on the booking, once while open). A retried event finds the report there and rolls back, so
 * the month's number isn't used up.
 */
@Injectable()
export class AutomaticReportsUseCase {
  constructor(
    @Inject(REPORT_REPOSITORY) private readonly reports: ReportRepository,
    @Inject(REPORT_REFERENCES) private readonly references: ReportReferences,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
  ) {}

  cashNotReceived(input: { paymentId: string; bookingId: string; orgId: string; customerId: string; by: string }, at: Date): Promise<boolean> {
    return this.once(at, (reference) =>
      Report.openCashCase({ id: newId(), reference, reporterId: input.by, orgId: input.orgId, bookingId: input.bookingId, customerId: input.customerId, paymentId: input.paymentId, text: '', now: at }),
    );
  }

  technicianDidntCome(input: { bookingId: string; orgId: string; customerId: string }, at: Date): Promise<boolean> {
    return this.once(at, (reference) =>
      Report.open({ id: newId(), reference, reporterId: input.customerId, side: 'customer', subject: { kind: 'booking', bookingId: input.bookingId }, orgId: input.orgId, customerId: null, reason: 'no_show', text: '', now: at }),
    );
  }

  private async once(at: Date, build: (reference: string) => Report): Promise<boolean> {
    try {
      await this.uow.run(async () => {
        const report = build(reportReference(at, await this.references.next(reportMonth(at))));
        if (!(await this.reports.create(report))) throw new AlreadyOpened();
      });
      return true;
    } catch (error) {
      if (error instanceof AlreadyOpened) return false;
      throw error;
    }
  }
}

class AlreadyOpened extends Error {}

/** Refund request timers: reminders the day before and on the day, and the miss at the end of the date. */
@Injectable()
export class RefundRequestTimersUseCase {
  constructor(
    @Inject(REFUND_REQUEST_REPOSITORY) private readonly refunds: RefundRequestRepository,
    @Inject(SUPPORT_TIMER_QUEUE) private readonly queue: SupportTimerQueue,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** On RefundRequested: the reminders still ahead and the miss (on the provider's calendar, as the request stored it). */
  async requested(input: { refundRequestId: string }): Promise<void> {
    const request = (await this.refunds.get(input.refundRequestId))?.snapshot();
    if (!request || request.status !== 'requested') return;
    const now = this.clock.now();
    const { reminders } = refundRequestTimes(request.payBy, request.timeZone);
    for (const [i, at] of reminders.entries()) if (at > now) await this.queue.add({ kind: 'refund-request-reminder', refundRequestId: request.id, n: i + 1 }, at);
    await this.queue.add({ kind: 'refund-request-due', refundRequestId: request.id }, request.dueAt);
  }

  async paid(input: { refundRequestId: string }): Promise<void> {
    for (const job of [1, 2].map((n): SupportTimerJob => ({ kind: 'refund-request-reminder', refundRequestId: input.refundRequestId, n })).concat({ kind: 'refund-request-due', refundRequestId: input.refundRequestId })) {
      await this.queue.remove(job);
    }
  }
}

/** Worker: runs a refund request job; each re-checks, so a stale one does nothing. */
@Injectable()
export class RunSupportTimerUseCase {
  constructor(
    @Inject(REFUND_REQUEST_REPOSITORY) private readonly refunds: RefundRequestRepository,
    @Inject(REPORT_REPOSITORY) private readonly reports: ReportRepository,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** True when it raised something. */
  execute(job: SupportTimerJob): Promise<boolean> {
    return this.uow.run(async () => {
      const request = await this.refunds.get(job.refundRequestId);
      if (!request) return false;
      const now = this.clock.now();
      if (job.kind === 'refund-request-reminder') {
        if (!request.remind({ n: job.n, now })) return false;
        return this.refunds.save(request, 'requested');
      }
      if (!request.miss({ now })) return false;
      if (!(await this.refunds.save(request, 'requested'))) return false;
      const report = await this.reports.get(request.snapshot().reportId);
      if (report) {
        const seen = report.snapshot().version;
        report.backToSernus({ now });
        if (!(await this.reports.save(report, seen))) throw changed();
      }
      return true;
    });
  }
}

const changed = () => new ConflictError('This report was just updated');
const invalidFile = () => new RuleViolationError('INVALID_FILE', 'Upload the file again: this one can’t be used');
