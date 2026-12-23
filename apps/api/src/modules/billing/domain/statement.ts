import type { ProviderMemberRole, StatementStatus } from '@sernus/contracts';
import { AggregateRoot } from '../../../shared/domain/aggregate-root.js';
import type { DomainEvent } from '../../../shared/domain/domain-event.js';
import { ForbiddenError, RuleViolationError } from '../../../shared/domain/errors.js';
import { statementDueOn, statementOverdueAt, statementPauseAt } from './statement-calendar.js';

export interface StatementProps {
  id: string;
  orgId: string;
  /** `YYYY-MM`, the WIB month the fees are for. */
  month: string;
  reference: string;
  feesTotal: number;
  bookingCount: number;
  sernusRefundsTotal: number;
  amountDue: number;
  dueOn: string;
  status: StatementStatus;
  issuedAt: Date;
  version: number;
  /** Automatic reminders sent so far (the 12th, the 15th). */
  remindersSent: number;
  /** Proofs Sernus rejected: each starts a new round of the Owner's and Admins' Needs action item. */
  proofRejections: number;
  proofMediaId: string | null;
  proofSentAt: Date | null;
  proofSentBy: string | null;
  rejectionReason: string | null;
  rejectedAt: Date | null;
  rejectedBy: string | null;
  overdueSince: Date | null;
  bookingsPausedAt: Date | null;
  paidAt: Date | null;
  paidBy: string | null;
}

/** `round`: how many proofs Sernus has rejected so far (the Needs action item is per round). */
type Ids = { statementId: string; orgId: string; round: number };
/** Issued on the 1st; the Owner and Admins see it (Needs action when something is due). */
export type StatementIssued = DomainEvent<'StatementIssued', Ids & { month: string; reference: string; amountDue: number; dueOn: string; waived: boolean }>;
export type StatementProofSent = DomainEvent<'StatementProofSent', Ids & { reference: string; by: string }>;
export type StatementProofRejected = DomainEvent<'StatementProofRejected', Ids & { reference: string; overdue: boolean }>;
/** A reminder (n = 1 on the 12th, 2 on the 15th; 0 when Sernus sends one by hand). */
export type StatementReminderDue = DomainEvent<'StatementReminderDue', Ids & { reference: string; dueOn: string; n: number; manual: boolean }>;
export type StatementOverdue = DomainEvent<'StatementOverdue', Ids & { reference: string; dueOn: string }>;
export type StatementBookingsPaused = DomainEvent<'StatementBookingsPaused', Ids & { reference: string }>;
export type StatementPaid = DomainEvent<'StatementPaid', Ids & { reference: string; amountDue: number }>;

const MANAGERS: ReadonlySet<ProviderMemberRole> = new Set(['owner', 'admin']);
const OPEN: ReadonlySet<StatementStatus> = new Set(['due', 'proof_sent', 'overdue']);
const notDue = () => new RuleViolationError('STATEMENT_NOT_DUE', 'Nothing is waiting to be paid on this statement');

/**
 * A business's admin fee statement for one month (13.2): its fees plus the refunds Sernus paid for it.
 * Due by the end of the 15th of the next month (WIB). The Owner or an Admin sends the transfer proof;
 * Sernus marks it paid or rejects the proof. Unpaid (and no proof waiting) it is overdue from the 16th
 * and pauses the business's bookings from the 22nd until paid. The repository bumps `version` on save.
 */
export class Statement extends AggregateRoot {
  private constructor(private props: StatementProps) {
    super();
  }

  static issue(input: { id: string; orgId: string; month: string; reference: string; feesTotal: number; bookingCount: number; sernusRefundsTotal: number; now: Date }): Statement {
    const amountDue = input.feesTotal + input.sernusRefundsTotal;
    const statement = new Statement({
      id: input.id,
      orgId: input.orgId,
      month: input.month,
      reference: input.reference,
      feesTotal: input.feesTotal,
      bookingCount: input.bookingCount,
      sernusRefundsTotal: input.sernusRefundsTotal,
      amountDue,
      dueOn: statementDueOn(input.month),
      status: amountDue > 0 ? 'due' : 'waived',
      issuedAt: input.now,
      version: 0,
      remindersSent: 0,
      proofRejections: 0,
      proofMediaId: null,
      proofSentAt: null,
      proofSentBy: null,
      rejectionReason: null,
      rejectedAt: null,
      rejectedBy: null,
      overdueSince: null,
      bookingsPausedAt: null,
      paidAt: null,
      paidBy: null,
    });
    const p = statement.props;
    statement.raise({
      type: 'StatementIssued',
      occurredAt: input.now,
      payload: { ...statement.ids(), month: p.month, reference: p.reference, amountDue, dueOn: p.dueOn, waived: p.status === 'waived' },
    } satisfies StatementIssued);
    return statement;
  }

  static restore(props: StatementProps): Statement {
    return new Statement(structuredClone(props));
  }

  /** Overdue and past the pause date: the business takes no new bookings while this stays unpaid. */
  get pausesBookings(): boolean {
    return this.props.bookingsPausedAt !== null && this.pausable();
  }

  /** The Owner or an Admin: the transfer proof, waiting for Sernus's check (no overdue clock meanwhile). */
  submitProof({ by, role, proofMediaId, now }: { by: string; role: ProviderMemberRole; proofMediaId: string; now: Date }): void {
    if (!MANAGERS.has(role)) throw new ForbiddenError('Only the Owner or an Admin pays admin fees');
    if (this.props.status !== 'due' && this.props.status !== 'overdue') throw notDue();
    Object.assign(this.props, { status: 'proof_sent', proofMediaId, proofSentAt: now, proofSentBy: by, rejectionReason: null, rejectedAt: null, rejectedBy: null });
    this.raise({ type: 'StatementProofSent', occurredAt: now, payload: { ...this.ids(), reference: this.props.reference, by } } satisfies StatementProofSent);
  }

  /** Sernus: the proof is wrong. Back to due, or overdue past the due date (pausing at once past the pause date). */
  rejectProof({ by, reason, now }: { by: string; reason: string; now: Date }): void {
    const p = this.props;
    if (p.status !== 'proof_sent') throw new RuleViolationError('NO_PROOF', 'No proof is waiting for a check');
    const overdue = now >= statementOverdueAt(p.month);
    Object.assign(p, { status: overdue ? 'overdue' : 'due', rejectionReason: reason, rejectedAt: now, rejectedBy: by, proofRejections: p.proofRejections + 1 });
    if (overdue) p.overdueSince ??= now;
    this.raise({ type: 'StatementProofRejected', occurredAt: now, payload: { ...this.ids(), reference: p.reference, overdue } } satisfies StatementProofRejected);
    if (overdue) this.pauseBookings(now);
  }

  /** Sernus: the transfer arrived (with or without a proof). */
  markPaid({ by, now }: { by: string; now: Date }): void {
    const p = this.props;
    if (!OPEN.has(p.status)) throw notDue();
    Object.assign(p, { status: 'paid', paidAt: now, paidBy: by });
    this.raise({ type: 'StatementPaid', occurredAt: now, payload: { ...this.ids(), reference: p.reference, amountDue: p.amountDue } } satisfies StatementPaid);
  }

  /** Automatic reminder `n` (1 = the 12th, 2 = the 15th): once each, only while due. */
  remind(n: number, now: Date): boolean {
    const p = this.props;
    if (p.status !== 'due' || p.remindersSent >= n) return false;
    p.remindersSent = n;
    this.raise({ type: 'StatementReminderDue', occurredAt: now, payload: { ...this.ids(), reference: p.reference, dueOn: p.dueOn, n, manual: false } } satisfies StatementReminderDue);
    return true;
  }

  /** Sernus sends a reminder from S01 while it is due or overdue. */
  remindByHand(now: Date): void {
    const p = this.props;
    if (p.status !== 'due' && p.status !== 'overdue') throw notDue();
    this.raise({ type: 'StatementReminderDue', occurredAt: now, payload: { ...this.ids(), reference: p.reference, dueOn: p.dueOn, n: 0, manual: true } } satisfies StatementReminderDue);
  }

  /** From 00:00 WIB the day after the due date, while still due: overdue (warning banner). */
  markOverdue(now: Date): boolean {
    const p = this.props;
    if (p.status !== 'due' || now < statementOverdueAt(p.month)) return false;
    Object.assign(p, { status: 'overdue', overdueSince: now });
    this.raise({ type: 'StatementOverdue', occurredAt: now, payload: { ...this.ids(), reference: p.reference, dueOn: p.dueOn } } satisfies StatementOverdue);
    return true;
  }

  /** From 00:00 WIB 7 days after the due date, while overdue: the business's bookings pause (once). */
  pauseBookings(now: Date): boolean {
    const p = this.props;
    if (!this.pausable() || p.bookingsPausedAt || now < statementPauseAt(p.month)) return false;
    p.bookingsPausedAt = now;
    this.raise({ type: 'StatementBookingsPaused', occurredAt: now, payload: { ...this.ids(), reference: p.reference } } satisfies StatementBookingsPaused);
    return true;
  }

  snapshot(): StatementProps {
    return structuredClone(this.props);
  }

  /**
   * Overdue keeps bookings paused, and so does a proof sent after Sernus rejected one: only the first proof
   * holds off or lifts the pause while Sernus checks it (decided 2026-12-23), so junk proofs can't loop.
   */
  private pausable(): boolean {
    const p = this.props;
    return p.status === 'overdue' || (p.status === 'proof_sent' && p.proofRejections > 0);
  }

  private ids(): Ids {
    return { statementId: this.props.id, orgId: this.props.orgId, round: this.props.proofRejections };
  }
}
