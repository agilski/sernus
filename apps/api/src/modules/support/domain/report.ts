import { PAYMENT_CASE_REASONS, REPORT_REASONS, type ReporterSide, type ReportReason, type ReportStatus, type ReportThread } from '@sernus/contracts';
import { AggregateRoot } from '../../../shared/domain/aggregate-root.js';
import type { DomainEvent } from '../../../shared/domain/domain-event.js';
import { RuleViolationError } from '../../../shared/domain/errors.js';
import { localDate } from '../../../shared/domain/zoned-time.js';

/** Reference months follow Sernus's home calendar (WIB), like booking references. */
const REFERENCE_TIME_ZONE = 'Asia/Jakarta';
const MAX_NUMBER = 99_999;

export const reportMonth = (at: Date): string => {
  const [year, month] = localDate(at, REFERENCE_TIME_ZONE).split('-');
  return `${year!.slice(2)}${month}`;
};

/** `RPT-YYMM-NNNN`: the month it was sent, then its number in that month (from 1, at least 4 digits). */
export const reportReference = (at: Date, n: number): string => {
  if (!Number.isInteger(n) || n < 1 || n > MAX_NUMBER) throw new RangeError(`A report number is 1–${MAX_NUMBER}`);
  return `RPT-${reportMonth(at)}-${String(n).padStart(4, '0')}`;
};

export type Subject = { kind: 'booking'; bookingId: string } | { kind: 'chat'; threadId: string } | { kind: 'provider'; orgId: string } | { kind: 'none' };

export interface ReportProps {
  id: string;
  reference: string;
  reporterId: string;
  side: ReporterSide;
  subject: Subject;
  /** The reporter's own business (provider side), or the business reported on (customer side); null from Help. */
  orgId: string | null;
  /** The customer a provider's report is about; null on a customer's report. */
  customerId: string | null;
  /** Cash not received: the payment that opened it. */
  paymentId: string | null;
  reason: ReportReason;
  text: string;
  status: ReportStatus;
  counterpartAsked: boolean;
  version: number;
  sentAt: Date;
  resolvedAt: Date | null;
  resolvedBy: string | null;
  resolution: string | null;
  /** Set while open (one open report per person and subject); null from Help and once resolved. */
  openKey: string | null;
}

type Parties = { reportId: string; reference: string; reason: ReportReason; reporterId: string; reporterSide: ReporterSide; orgId: string | null; customerId: string | null; bookingId: string | null };
export type ReportOpened = DomainEvent<'ReportOpened', Parties>;
/** Sernus wrote on a thread; `firstAsk` when it is the first time the counterpart is asked to act. */
export type ReportMessageSent = DomainEvent<'ReportMessageSent', Parties & { thread: ReportThread; firstAsk: boolean }>;
export type ReportResolved = DomainEvent<'ReportResolved', Parties & { counterpartAsked: boolean }>;
/** Sernus acted on the payment (asked the customer to pay by transfer or QRIS, or marked it received). */
export type ReportPaymentAction = DomainEvent<'ReportPaymentAction', Parties & { action: 'ask_to_pay' | 'mark_received' }>;

export type OpenReportInput = {
  id: string;
  reference: string;
  reporterId: string;
  side: ReporterSide;
  subject: Subject;
  orgId: string | null;
  customerId: string | null;
  reason: ReportReason;
  text: string;
  now: Date;
};

const subjectId = (s: Subject): string | null => (s.kind === 'booking' ? s.bookingId : s.kind === 'chat' ? s.threadId : s.kind === 'provider' ? s.orgId : null);

/**
 * A report to Sernus (13.1). The reporter writes on their thread with Sernus; the counterpart (the
 * provider for a customer's report, the customer for a provider's) sees it only once Sernus asks them
 * to act, then on their own thread. Sernus resolves it with a note. Every change bumps the version.
 */
export class Report extends AggregateRoot {
  private constructor(private props: ReportProps) {
    super();
  }

  static open(input: OpenReportInput): Report {
    const allowed = REPORT_REASONS[input.side][input.subject.kind] ?? [];
    if (!allowed.includes(input.reason)) throw new RuleViolationError('REASON_NOT_ALLOWED', 'This reason isn’t offered here', { allowed: [...allowed] });
    const id = subjectId(input.subject);
    const report = new Report({
      id: input.id,
      reference: input.reference,
      reporterId: input.reporterId,
      side: input.side,
      subject: input.subject,
      orgId: input.orgId,
      customerId: input.side === 'provider' ? input.customerId : null,
      paymentId: null,
      reason: input.reason,
      text: input.text,
      status: 'sent',
      counterpartAsked: false,
      version: 0,
      sentAt: input.now,
      resolvedAt: null,
      resolvedBy: null,
      resolution: null,
      openKey: id ? `${input.reporterId}:${input.subject.kind}:${id}` : null,
    });
    report.raise({ type: 'ReportOpened', occurredAt: input.now, payload: report.parties() } satisfies ReportOpened);
    return report;
  }

  /** Cash "Not received" (billing): the member who did the job reports it; the customer was told then, so they are in it from the start. */
  static openCashCase(input: { id: string; reference: string; reporterId: string; orgId: string; bookingId: string; customerId: string; paymentId: string; text: string; now: Date }): Report {
    const report = new Report({
      id: input.id,
      reference: input.reference,
      reporterId: input.reporterId,
      side: 'provider',
      subject: { kind: 'booking', bookingId: input.bookingId },
      orgId: input.orgId,
      customerId: input.customerId,
      paymentId: input.paymentId,
      reason: 'cash_not_received',
      text: input.text,
      status: 'sent',
      counterpartAsked: true,
      version: 0,
      sentAt: input.now,
      resolvedAt: null,
      resolvedBy: null,
      resolution: null,
      openKey: null,
    });
    report.raise({ type: 'ReportOpened', occurredAt: input.now, payload: report.parties() } satisfies ReportOpened);
    return report;
  }

  static restore(props: ReportProps): Report {
    return new Report(structuredClone(props));
  }

  /** The other side, who may be asked to act: the provider business or the customer; null from Help or about a chat with no business. */
  counterpart(): { kind: 'customer' | 'provider'; id: string } | null {
    const p = this.props;
    if (p.side === 'provider') return p.customerId ? { kind: 'customer', id: p.customerId } : null;
    return p.orgId ? { kind: 'provider', id: p.orgId } : null;
  }

  isPaymentCase(): boolean {
    return PAYMENT_CASE_REASONS.includes(this.props.reason);
  }

  /** Sernus picked it up: Report sent → Sernus is reviewing. Nothing to do otherwise. */
  review({ now }: { now: Date }): void {
    this.requireOpen();
    if (this.props.status === 'sent') this.change({ status: 'reviewing' }, now);
  }

  /** A message from Sernus. To the counterpart, the first one asks them to act (Waiting). */
  message({ thread, now }: { thread: ReportThread; now: Date }): void {
    this.requireOpen();
    let firstAsk = false;
    if (thread === 'counterpart') {
      if (!this.counterpart()) throw new RuleViolationError('NO_COUNTERPART', 'No one else is in this report');
      firstAsk = !this.props.counterpartAsked;
      this.change({ status: 'waiting', counterpartAsked: true }, now);
    } else {
      this.change({ status: this.props.status === 'sent' ? 'reviewing' : this.props.status }, now);
    }
    this.raise({ type: 'ReportMessageSent', occurredAt: now, payload: { ...this.parties(), thread, firstAsk } } satisfies ReportMessageSent);
  }

  /** A reply to Sernus: the reporter until resolved; the counterpart once asked (Waiting → reviewing again). */
  reply({ thread, now }: { thread: ReportThread; now: Date }): void {
    this.requireOpen();
    if (thread === 'counterpart') {
      if (!this.props.counterpartAsked) throw new RuleViolationError('NOT_ASKED', 'Sernus hasn’t asked you about this report');
      this.change({ status: this.props.status === 'waiting' ? 'reviewing' : this.props.status }, now);
    } else {
      this.change({}, now);
    }
  }

  /** Sernus asked the provider to refund the customer: only on a customer's report about a booking. */
  refundRequested({ now }: { now: Date }): void {
    this.requireOpen();
    const p = this.props;
    if (p.side !== 'customer' || p.subject.kind !== 'booking' || !p.orgId) throw new RuleViolationError('NO_REFUND_REQUEST', 'A refund is asked only on a customer’s booking report');
    this.change({ status: 'waiting', counterpartAsked: true }, now);
  }

  /** The refund's date passed with no proof, or the provider sent it: Sernus looks again. */
  backToSernus({ now }: { now: Date }): void {
    if (this.props.status === 'resolved') return;
    this.change({ status: 'reviewing' }, now);
  }

  /** Sernus acted on the payment of a payment case; billing made the change in the same transaction. */
  paymentAction({ action, now }: { action: 'ask_to_pay' | 'mark_received'; now: Date }): void {
    this.requireOpen();
    if (!this.isPaymentCase()) throw new RuleViolationError('NOT_PAYMENT_CASE', 'Only a payment report can change the payment');
    this.change({ status: this.props.status === 'sent' ? 'reviewing' : this.props.status }, now);
    this.raise({ type: 'ReportPaymentAction', occurredAt: now, payload: { ...this.parties(), action } } satisfies ReportPaymentAction);
  }

  /** A change from a Sernus action on the payment or the invoice (no status change). */
  touched({ now }: { now: Date }): void {
    this.requireOpen();
    this.change({ status: this.props.status === 'sent' ? 'reviewing' : this.props.status }, now);
  }

  resolve({ by, note, now }: { by: string; note: string; now: Date }): void {
    this.requireOpen();
    this.change({ status: 'resolved', resolvedAt: now, resolvedBy: by, resolution: note, openKey: null }, now);
    this.raise({ type: 'ReportResolved', occurredAt: now, payload: { ...this.parties(), counterpartAsked: this.props.counterpartAsked } } satisfies ReportResolved);
  }

  snapshot(): ReportProps {
    return structuredClone(this.props);
  }

  private requireOpen(): void {
    if (this.props.status === 'resolved') throw new RuleViolationError('REPORT_RESOLVED', 'This report is resolved');
  }

  private change(patch: Partial<ReportProps>, _now: Date): void {
    this.props = { ...this.props, ...patch, version: this.props.version + 1 };
  }

  private parties(): Parties {
    const p = this.props;
    return {
      reportId: p.id,
      reference: p.reference,
      reason: p.reason,
      reporterId: p.reporterId,
      reporterSide: p.side,
      orgId: p.orgId,
      customerId: p.customerId,
      bookingId: p.subject.kind === 'booking' ? p.subject.bookingId : null,
    };
  }
}
