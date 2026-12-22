import type { CashNotReceivedReason, InvoiceStatus, PaymentMethod, PaymentRejectReason, PaymentStatus, ProviderMemberRole } from '@sernus/contracts';
import { AggregateRoot } from '../../../shared/domain/aggregate-root.js';
import type { DomainEvent } from '../../../shared/domain/domain-event.js';
import { ForbiddenError, RuleViolationError } from '../../../shared/domain/errors.js';

/** What a payment pays: the final invoice (9.2) or a quote's deposit (12.3). */
export type PaymentPurpose = 'invoice' | 'deposit';

export interface PaymentProps {
  id: string;
  purpose: PaymentPurpose;
  /** The invoice it pays; null for a deposit. */
  invoiceId: string | null;
  bookingId: string;
  orgId: string;
  customerId: string;
  method: PaymentMethod;
  /** What the customer says they paid: the invoice total, minus a quote’s deposit (12.5). */
  amount: number;
  proofMediaId: string | null;
  status: PaymentStatus;
  submittedAt: Date;
  decidedAt: Date | null;
  decidedBy: string | null;
  rejection: { reason: PaymentRejectReason; note: string | null } | null;
  cashNotReceived: { reason: CashNotReceivedReason; note: string | null } | null;
}

/** The invoice as a payment needs it. */
export interface PayableInvoice {
  id: string;
  bookingId: string;
  orgId: string;
  customerId: string;
  status: InvoiceStatus;
  total: number;
}

type Ids = { paymentId: string; purpose: PaymentPurpose; invoiceId: string | null; bookingId: string; orgId: string; customerId: string };
export type PaymentSubmitted = DomainEvent<'PaymentSubmitted', Ids & { method: PaymentMethod; amount: number }>;
export type PaymentConfirmed = DomainEvent<'PaymentConfirmed', Ids & { method: PaymentMethod; amount: number }>;
export type PaymentRejected = DomainEvent<'PaymentRejected', Ids & { reason: PaymentRejectReason }>;
/** Sernus voided the open payment on a report (13.1): the customer pays again by transfer or QRIS (a fresh round). */
export type PaymentVoided = DomainEvent<'PaymentVoided', Ids>;
/** A report to Sernus (13.1): the booking stays Finished, the customer is told. */
export type CashNotReceived = DomainEvent<'CashNotReceived', Ids & { reason: CashNotReceivedReason; by: string }>;

const MANAGERS: ReadonlySet<ProviderMemberRole> = new Set(['owner', 'admin']);

/** The open payment of an invoice: one waiting for the provider, or cash not received (with Sernus). */
export const OPEN_PAYMENT: ReadonlySet<PaymentStatus> = new Set(['pending', 'not_received']);

/**
 * A payment of the final invoice (9.2), made directly to the provider. Transfer or QRIS: the
 * customer's proof, which the Owner or an Admin confirms or rejects (the customer pays again).
 * Cash: the customer's "I paid in cash", which only the member who did the job confirms or reports
 * as not received. One open payment per invoice; a decided one never changes.
 */
export class Payment extends AggregateRoot {
  private constructor(private props: PaymentProps) {
    super();
  }

  static submit(input: {
    id: string;
    invoice: PayableInvoice;
    /** The methods the business offers on this booking. */
    offered: readonly PaymentMethod[];
    /** The invoice's open payment, if any. */
    open: PaymentStatus | null;
    by: string;
    method: PaymentMethod;
    proofMediaId: string | null;
    now: Date;
  }): Payment {
    const { invoice, method, proofMediaId, now } = input;
    if (input.by !== invoice.customerId) throw new ForbiddenError('Only the booking’s customer pays it');
    if (invoice.status !== 'issued') throw notDue();
    if (input.open === 'pending') throw new RuleViolationError('PAYMENT_OPEN', 'A payment is waiting for the provider to check it');
    if (input.open === 'not_received') throw new RuleViolationError('PAYMENT_UNDER_REVIEW', 'Sernus is looking into the cash payment');
    if (!input.offered.includes(method)) throw new RuleViolationError('METHOD_NOT_OFFERED', 'This business doesn’t take this payment method here', { offered: [...input.offered] });
    if (method === 'cash' && proofMediaId) throw new RuleViolationError('PROOF_NOT_ALLOWED', 'A cash payment has no proof');
    if (method !== 'cash' && !proofMediaId) throw new RuleViolationError('PROOF_REQUIRED', 'Upload the proof of payment');
    const payment = new Payment({
      id: input.id,
      purpose: 'invoice',
      invoiceId: invoice.id,
      bookingId: invoice.bookingId,
      orgId: invoice.orgId,
      customerId: invoice.customerId,
      method,
      amount: invoice.total,
      proofMediaId,
      status: 'pending',
      submittedAt: now,
      decidedAt: null,
      decidedBy: null,
      rejection: null,
      cashNotReceived: null,
    });
    payment.raise({ type: 'PaymentSubmitted', occurredAt: now, payload: { ...payment.ids(), method, amount: invoice.total } } satisfies PaymentSubmitted);
    return payment;
  }

  /**
   * A quote's deposit (12.3): transfer or QRIS with proof, never cash, for the deposit amount; the
   * Owner or an Admin confirms or rejects it. The booking checks the deadline (billing asks it).
   */
  static submitDeposit(input: {
    id: string;
    deposit: { bookingId: string; orgId: string; customerId: string; amount: number };
    offered: readonly PaymentMethod[];
    open: PaymentStatus | null;
    by: string;
    method: PaymentMethod;
    proofMediaId: string | null;
    now: Date;
  }): Payment {
    const { deposit, method, proofMediaId, now } = input;
    if (input.by !== deposit.customerId) throw new ForbiddenError('Only the booking’s customer pays the deposit');
    if (input.open === 'pending') throw new RuleViolationError('PAYMENT_OPEN', 'A payment is waiting for the provider to check it');
    const offered = input.offered.filter((m) => m !== 'cash');
    if (!(offered as readonly PaymentMethod[]).includes(method)) throw new RuleViolationError('METHOD_NOT_OFFERED', 'A deposit is paid by transfer or QRIS', { offered });
    if (!proofMediaId) throw new RuleViolationError('PROOF_REQUIRED', 'Upload the proof of payment');
    const payment = new Payment({
      id: input.id,
      purpose: 'deposit',
      invoiceId: null,
      bookingId: deposit.bookingId,
      orgId: deposit.orgId,
      customerId: deposit.customerId,
      method,
      amount: deposit.amount,
      proofMediaId,
      status: 'pending',
      submittedAt: now,
      decidedAt: null,
      decidedBy: null,
      rejection: null,
      cashNotReceived: null,
    });
    payment.raise({ type: 'PaymentSubmitted', occurredAt: now, payload: { ...payment.ids(), method, amount: deposit.amount } } satisfies PaymentSubmitted);
    return payment;
  }

  static restore(props: PaymentProps): Payment {
    return new Payment(structuredClone(props));
  }

  /** Confirm received (a proof: the Owner or an Admin) or Cash received (the member who did the job). */
  confirm({ by, role, onTheJob, now }: { by: string; role: ProviderMemberRole; onTheJob: boolean; now: Date }): void {
    this.requirePending();
    if (this.props.method === 'cash') {
      if (!onTheJob) throw new ForbiddenError('Only the member who did the job confirms cash');
    } else if (!MANAGERS.has(role)) {
      throw new ForbiddenError('Only the Owner or an Admin confirms a payment proof');
    }
    this.decide('confirmed', by, now);
    const p = this.props;
    this.raise({ type: 'PaymentConfirmed', occurredAt: now, payload: { ...this.ids(), method: p.method, amount: p.amount } } satisfies PaymentConfirmed);
  }

  /** Reject a transfer or QRIS proof; the customer sees why and pays again. */
  reject({ by, role, reason, note, now }: { by: string; role: ProviderMemberRole; reason: PaymentRejectReason; note: string | null; now: Date }): void {
    this.requirePending();
    if (this.props.method === 'cash') throw new RuleViolationError('NOT_FOR_CASH', 'Cash is reported as not received, not rejected');
    if (!MANAGERS.has(role)) throw new ForbiddenError('Only the Owner or an Admin rejects a payment proof');
    this.decide('rejected', by, now);
    this.props.rejection = { reason, note };
    this.raise({ type: 'PaymentRejected', occurredAt: now, payload: { ...this.ids(), reason } } satisfies PaymentRejected);
  }

  /** Not received (cash): a report goes to Sernus; the booking stays Finished. */
  cashNotReceived({ by, onTheJob, reason, note, now }: { by: string; onTheJob: boolean; reason: CashNotReceivedReason; note: string | null; now: Date }): void {
    this.requirePending();
    if (this.props.method !== 'cash') throw new RuleViolationError('ONLY_FOR_CASH', 'Only a cash payment is reported as not received');
    if (!onTheJob) throw new ForbiddenError('Only the member who did the job reports the cash');
    this.decide('not_received', by, now);
    this.props.cashNotReceived = { reason, note };
    this.raise({ type: 'CashNotReceived', occurredAt: now, payload: { ...this.ids(), reason, by } } satisfies CashNotReceived);
  }

  /** Sernus on a payment case (13.1): closes the open payment (waiting or cash not received). */
  voidBySernus({ by, now }: { by: string; now: Date }): void {
    this.requireOpen();
    this.decide('voided', by, now);
    this.raise({ type: 'PaymentVoided', occurredAt: now, payload: this.ids() } satisfies PaymentVoided);
  }

  /** Sernus on a payment case (13.1): the open payment was received after all (the booking completes, billing checks). */
  confirmBySernus({ by, now }: { by: string; now: Date }): void {
    this.requireOpen();
    this.decide('confirmed', by, now);
    const p = this.props;
    this.raise({ type: 'PaymentConfirmed', occurredAt: now, payload: { ...this.ids(), method: p.method, amount: p.amount } } satisfies PaymentConfirmed);
  }

  snapshot(): PaymentProps {
    return structuredClone(this.props);
  }

  private requirePending(): void {
    if (this.props.status !== 'pending') throw new RuleViolationError('PAYMENT_DECIDED', 'This payment was already handled', { status: this.props.status });
  }

  private requireOpen(): void {
    if (!OPEN_PAYMENT.has(this.props.status)) throw new RuleViolationError('PAYMENT_DECIDED', 'This payment was already handled', { status: this.props.status });
  }

  private decide(status: PaymentStatus, by: string, now: Date): void {
    this.props = { ...this.props, status, decidedAt: now, decidedBy: by };
  }

  private ids(): Ids {
    const p = this.props;
    return { paymentId: p.id, purpose: p.purpose, invoiceId: p.invoiceId, bookingId: p.bookingId, orgId: p.orgId, customerId: p.customerId };
  }
}

const notDue = () => new RuleViolationError('INVOICE_NOT_DUE', 'This invoice isn’t waiting for a payment');
