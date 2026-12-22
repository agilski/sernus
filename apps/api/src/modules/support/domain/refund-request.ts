import { REFUND_REQUEST_DAYS_MAX, type ProviderMemberRole, type RefundRequestStatus } from '@sernus/contracts';
import { AggregateRoot } from '../../../shared/domain/aggregate-root.js';
import type { DomainEvent } from '../../../shared/domain/domain-event.js';
import { ForbiddenError, RuleViolationError } from '../../../shared/domain/errors.js';
import { addDays, localDate, utcAt } from '../../../shared/domain/zoned-time.js';

export interface RefundRequestProps {
  id: string;
  reportId: string;
  bookingId: string;
  orgId: string;
  customerId: string;
  amount: number;
  /** The last day to refund, on the provider's calendar (YYYY-MM-DD). */
  payBy: string;
  /** The end of that day (UTC). */
  dueAt: Date;
  timeZone: string;
  status: RefundRequestStatus;
  requestedBy: string;
  requestedAt: Date;
  proofMediaId: string | null;
  paidBy: string | null;
  paidAt: Date | null;
}

type Ids = { refundRequestId: string; reportId: string; bookingId: string; orgId: string; customerId: string; amount: number; payBy: string; dueAt: string };
export type RefundRequested = DomainEvent<'RefundRequested', Ids>;
/** The day before and on the day (09:00, provider's calendar) while no proof is in. */
export type RefundRequestReminderDue = DomainEvent<'RefundRequestReminderDue', Ids & { n: number }>;
/** No proof by the end of the date: back to Sernus to pay. */
export type RefundRequestMissed = DomainEvent<'RefundRequestMissed', Ids>;
/** The proof is in: the provider's (byProvider) or, after a miss, Sernus's own (onto the next statement, 13.2). */
export type RefundRequestPaid = DomainEvent<'RefundRequestPaid', Ids & { byProvider: boolean }>;

const MANAGERS: ReadonlySet<ProviderMemberRole> = new Set(['owner', 'admin']);
const REMINDER_MINUTE = 9 * 60;

/** When the reminders go (09:00 the day before and on the day) and when the date is missed (the next midnight). */
export const refundRequestTimes = (payBy: string, timeZone: string): { reminders: Date[]; dueAt: Date } => ({
  reminders: [utcAt(addDays(payBy, -1), REMINDER_MINUTE, timeZone), utcAt(payBy, REMINDER_MINUTE, timeZone)],
  dueAt: utcAt(addDays(payBy, 1), 0, timeZone),
});

/**
 * Sernus asks a provider to refund a customer by a date (13.1, RP-03, RP-04). The Owner or an Admin
 * uploads the transfer proof; with no proof by the end of the date it goes back to Sernus, which pays
 * the customer itself and records its own proof (the amount goes onto the provider's next statement).
 */
export class RefundRequest extends AggregateRoot {
  private constructor(private props: RefundRequestProps) {
    super();
  }

  static request(input: { id: string; reportId: string; bookingId: string; orgId: string; customerId: string; amount: number; payBy: string; timeZone: string; by: string; now: Date }): RefundRequest {
    if (!Number.isInteger(input.amount) || input.amount < 1) throw new RuleViolationError('INVALID_REFUND', 'A refund is at least Rp 1, in whole Rupiah');
    const today = localDate(input.now, input.timeZone);
    if (input.payBy < today || input.payBy > addDays(today, REFUND_REQUEST_DAYS_MAX)) {
      throw new RuleViolationError('PAY_BY_INVALID', `The date is today or up to ${REFUND_REQUEST_DAYS_MAX} days ahead`, { today });
    }
    const request = new RefundRequest({
      id: input.id,
      reportId: input.reportId,
      bookingId: input.bookingId,
      orgId: input.orgId,
      customerId: input.customerId,
      amount: input.amount,
      payBy: input.payBy,
      dueAt: refundRequestTimes(input.payBy, input.timeZone).dueAt,
      timeZone: input.timeZone,
      status: 'requested',
      requestedBy: input.by,
      requestedAt: input.now,
      proofMediaId: null,
      paidBy: null,
      paidAt: null,
    });
    request.raise({ type: 'RefundRequested', occurredAt: input.now, payload: request.ids() } satisfies RefundRequested);
    return request;
  }

  static restore(props: RefundRequestProps): RefundRequest {
    return new RefundRequest(structuredClone(props));
  }

  /** The provider's transfer proof: while requested, or late after a miss until Sernus has paid. */
  record({ by, role, proofMediaId, now }: { by: string; role: ProviderMemberRole; proofMediaId: string; now: Date }): void {
    if (!MANAGERS.has(role)) throw new ForbiddenError('Only the Owner or an Admin sends the refund proof');
    if (this.props.status !== 'requested' && this.props.status !== 'missed') throw done();
    this.paid('refunded', by, proofMediaId, now, true);
  }

  /** Sernus refunded the customer itself, only after a missed date. */
  paidBySernus({ by, proofMediaId, now }: { by: string; proofMediaId: string; now: Date }): void {
    if (this.props.status !== 'missed') throw new RuleViolationError('REFUND_NOT_MISSED', 'Sernus pays only after the provider missed the date', { status: this.props.status });
    this.paid('sernus_paid', by, proofMediaId, now, false);
  }

  /** From the end of the date with no proof; false when there is nothing to do. */
  miss({ now }: { now: Date }): boolean {
    if (this.props.status !== 'requested' || now < this.props.dueAt) return false;
    this.props.status = 'missed';
    this.raise({ type: 'RefundRequestMissed', occurredAt: now, payload: this.ids() } satisfies RefundRequestMissed);
    return true;
  }

  remind({ n, now }: { n: number; now: Date }): boolean {
    if (this.props.status !== 'requested') return false;
    this.raise({ type: 'RefundRequestReminderDue', occurredAt: now, payload: { ...this.ids(), n } } satisfies RefundRequestReminderDue);
    return true;
  }

  snapshot(): RefundRequestProps {
    return structuredClone(this.props);
  }

  private paid(status: 'refunded' | 'sernus_paid', by: string, proofMediaId: string, now: Date, byProvider: boolean): void {
    this.props = { ...this.props, status, paidBy: by, paidAt: now, proofMediaId };
    this.raise({ type: 'RefundRequestPaid', occurredAt: now, payload: { ...this.ids(), byProvider } } satisfies RefundRequestPaid);
  }

  private ids(): Ids {
    const p = this.props;
    return { refundRequestId: p.id, reportId: p.reportId, bookingId: p.bookingId, orgId: p.orgId, customerId: p.customerId, amount: p.amount, payBy: p.payBy, dueAt: p.dueAt.toISOString() };
  }
}

const done = () => new RuleViolationError('REFUND_DONE', 'This refund was already paid');
