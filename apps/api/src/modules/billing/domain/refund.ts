import { refundDueBy, type ProviderMemberRole, type RefundAskedBy, type RefundStatus } from '@sernus/contracts';
import { AggregateRoot } from '../../../shared/domain/aggregate-root.js';
import type { DomainEvent } from '../../../shared/domain/domain-event.js';
import { ForbiddenError, RuleViolationError } from '../../../shared/domain/errors.js';

export interface RefundProps {
  id: string;
  bookingId: string;
  orgId: string;
  customerId: string;
  /** The deposit that was paid. */
  deposit: number;
  /** What goes back to the customer: 0 (no refund) up to the whole deposit. */
  amount: number;
  askedBy: RefundAskedBy;
  /** The provider's reason for cancelling (shown to the customer). */
  reason: string;
  cancelledAt: Date;
  cancelledBy: string;
  status: RefundStatus;
  /** 3 days after the cancel while something is to refund; null with no refund. */
  dueBy: Date | null;
  proofMediaId: string | null;
  refundedAt: Date | null;
  refundedBy: string | null;
}

/** Something is to refund: the Owner and Admins have it in Needs action until the proof is in. */
export type RefundDue = DomainEvent<'RefundDue', { refundId: string; bookingId: string; orgId: string; customerId: string; amount: number; dueBy: string; by: string }>;
/** A reminder (1, 2 and 3 days after the cancel) while the proof is missing; `overdue` from the deadline on. */
export type RefundReminderDue = DomainEvent<'RefundReminderDue', { refundId: string; bookingId: string; orgId: string; amount: number; dueBy: string; n: number; overdue: boolean }>;
/** The proof is in: the refund is done (the customer can still report it to Sernus). */
export type RefundRecorded = DomainEvent<'RefundRecorded', { refundId: string; bookingId: string; orgId: string; customerId: string; amount: number; by: string }>;

const MANAGERS: ReadonlySet<ProviderMemberRole> = new Set(['owner', 'admin']);

/**
 * A quote booking cancelled after its deposit (12.5): what goes back to the customer. Opened in the
 * cancel's transaction. With an amount it is due within 3 days; the Owner or an Admin transfers it
 * and uploads the proof, which finishes it. With no refund it only records the decision.
 */
export class Refund extends AggregateRoot {
  private constructor(private props: RefundProps) {
    super();
  }

  static open(input: Pick<RefundProps, 'id' | 'bookingId' | 'orgId' | 'customerId' | 'deposit' | 'amount' | 'askedBy' | 'reason'> & { by: string; now: Date }): Refund {
    const { by, now, ...rest } = input;
    if (!Number.isInteger(rest.amount) || rest.amount < 0) throw new RuleViolationError('INVALID_REFUND', 'A refund is whole Rupiah, not negative');
    if (rest.amount > rest.deposit) throw new RuleViolationError('REFUND_TOO_LARGE', 'A refund can’t be more than the deposit', { deposit: rest.deposit });
    const due = rest.amount > 0;
    const refund = new Refund({
      ...rest,
      cancelledAt: now,
      cancelledBy: by,
      status: due ? 'due' : 'none',
      dueBy: due ? refundDueBy(now) : null,
      proofMediaId: null,
      refundedAt: null,
      refundedBy: null,
    });
    if (due) {
      const p = refund.props;
      refund.raise({
        type: 'RefundDue',
        occurredAt: now,
        payload: { refundId: p.id, bookingId: p.bookingId, orgId: p.orgId, customerId: p.customerId, amount: p.amount, dueBy: p.dueBy!.toISOString(), by },
      } satisfies RefundDue);
    }
    return refund;
  }

  static restore(props: RefundProps): Refund {
    return new Refund(structuredClone(props));
  }

  /** The transfer proof (late is fine): refunded, done. */
  record({ by, role, proofMediaId, now }: { by: string; role: ProviderMemberRole; proofMediaId: string; now: Date }): void {
    if (!MANAGERS.has(role)) throw new ForbiddenError('Only the Owner or an Admin records a refund');
    if (this.props.status !== 'due') throw new RuleViolationError('REFUND_DONE', 'Nothing is left to refund');
    Object.assign(this.props, { status: 'refunded', proofMediaId, refundedAt: now, refundedBy: by });
    const p = this.props;
    this.raise({
      type: 'RefundRecorded',
      occurredAt: now,
      payload: { refundId: p.id, bookingId: p.bookingId, orgId: p.orgId, customerId: p.customerId, amount: p.amount, by },
    } satisfies RefundRecorded);
  }

  /** A reminder job: only while due; false otherwise. */
  remind({ n, now }: { n: number; now: Date }): boolean {
    const p = this.props;
    if (p.status !== 'due' || !p.dueBy) return false;
    this.raise({
      type: 'RefundReminderDue',
      occurredAt: now,
      payload: { refundId: p.id, bookingId: p.bookingId, orgId: p.orgId, amount: p.amount, dueBy: p.dueBy.toISOString(), n, overdue: now >= p.dueBy },
    } satisfies RefundReminderDue);
    return true;
  }

  snapshot(): RefundProps {
    return structuredClone(this.props);
  }
}
