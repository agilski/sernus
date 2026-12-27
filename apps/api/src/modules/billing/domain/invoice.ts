import {
  INVOICE_LINES_MAX,
  INVOICE_SUBTOTAL_MAX,
  invoiceTotals,
  warrantyEndsOn,
  type InvoiceStatus,
  type InvoiceWarranty,
  type ProviderMemberRole,
  type WarrantyLength,
} from '@sernus/contracts';
import { AggregateRoot } from '../../../shared/domain/aggregate-root.js';
import type { DomainEvent } from '../../../shared/domain/domain-event.js';
import { ConflictError, ForbiddenError, RuleViolationError } from '../../../shared/domain/errors.js';

export interface InvoiceLineData {
  description: string;
  qty: number;
  unitPrice: number;
}

export interface InvoiceProps {
  id: string;
  bookingId: string;
  orgId: string;
  customerId: string;
  status: InvoiceStatus;
  /** The booking's admin fee snapshot (Rp 5.000, waived at launch). */
  adminFee: { amount: number; waived: boolean };
  /** One more on every change (draft edits too): what the screen sends back. */
  version: number;
  /** 0 while a draft, 1 once submitted (the one revision the customer ever sees). */
  revision: number;
  lines: InvoiceLineData[];
  /** When it was submitted; null while a draft. */
  issuedAt: Date | null;
  /** When the draft last changed or it was submitted, and by whom. */
  updatedAt: Date;
  updatedBy: string;
  /** Cash is offered on standard bookings only (quote deposits and balances are transfer or QRIS). */
  allowsCash: boolean;
  /** The booked services and the day the job was marked Finished (provider's calendar); null on invoices drafted before 11.2 and on custom quote jobs. */
  booked: BookedServices | null;
  /** The warranties covering the booked services as they were when it was sent (11.2); empty on a draft. */
  warranties: InvoiceWarranty[];
  /** A quote's deposit already paid (12.5), kept at Finish; 0 without one. The customer pays the rest. */
  deposit: number;
  /** Sernus reopened the sent invoice (13.1): once only; the next send is revision 2. */
  reopenedAt: Date | null;
}

/** What was booked (a Book Now booking: 1–5 services, 15.3; a quote job: its one service) and when the job finished. */
export interface BookedServices {
  services: { listingId: string; title: string }[];
  /** YYYY-MM-DD in the provider's time zone: warranties run from it. */
  finishedOn: string;
}

/** A warranty of the business covering a booked service, as the catalog has it at sending. */
export interface WarrantyTermsData {
  title: string;
  covered: string;
  length: WarrantyLength;
}

/** A warranty and the booked service it covers (one per service it covers). */
export type CoveredWarranty = WarrantyTermsData & { serviceTitle: string };

/** The final invoice was submitted to the customer: ids, the total and what is left to pay after a deposit (the lines stay in billing). */
/** Sernus reopened it (13.1): the customer is told; the Owner and Admins fix and send it again. */
export type InvoiceReopened = DomainEvent<'InvoiceReopened', { invoiceId: string; bookingId: string; orgId: string; customerId: string }>;
export type InvoiceIssued = DomainEvent<'InvoiceIssued', { invoiceId: string; bookingId: string; orgId: string; customerId: string; total: number; balance: number }>;


const MANAGERS: ReadonlySet<ProviderMemberRole> = new Set(['owner', 'admin']);

type Change = { by: string; role: ProviderMemberRole; seenVersion: number; now: Date };

/**
 * The final invoice of a booking (9.1): a draft when the job finishes, which only the team sees and
 * the Owner or an Admin edits; they submit it once, and from then on it never changes (a wrong
 * one is reopened only by Sernus support, 13.1). Paid once a payment of it is confirmed (9.2).
 */
export class Invoice extends AggregateRoot {
  private constructor(private props: InvoiceProps) {
    super();
  }

  static draft(input: Pick<InvoiceProps, 'id' | 'bookingId' | 'orgId' | 'customerId' | 'adminFee' | 'lines' | 'allowsCash' | 'booked'> & { deposit?: number; by: string; now: Date }): Invoice {
    const { by, now, deposit = 0, ...rest } = input;
    checkLines(rest.lines);
    return new Invoice({ ...rest, deposit, lines: rest.lines.map(copy), status: 'draft', version: 0, revision: 0, issuedAt: null, updatedAt: now, updatedBy: by, warranties: [], reopenedAt: null });
  }

  static restore(props: InvoiceProps): Invoice {
    return Invoice.copyOf(props);
  }

  private static copyOf(props: InvoiceProps): Invoice {
    return new Invoice(structuredClone(props));
  }

  /** A payment of it was confirmed (9.2): submitted → paid. */
  markPaid(): void {
    if (this.props.status !== 'issued') throw notDue();
    this.props = { ...this.props, status: 'paid', version: this.props.version + 1 };
  }

  /**
   * Submit (Send invoice): the draft goes to the customer, locked for good, with a copy of the
   * warranties covering the booked services (later edits or deletes don't change it).
   */
  send({ by, role, seenVersion, now, warranties }: Change & { warranties: readonly CoveredWarranty[] }): void {
    this.check(role, seenVersion);
    if (this.props.status !== 'draft') throw new RuleViolationError('INVOICE_SENT', 'The invoice was already sent');
    if (this.balance() < 0) throw new RuleViolationError('INVOICE_BELOW_DEPOSIT', 'The invoice can’t be less than the deposit paid', { deposit: this.props.deposit });
    const booked = this.props.booked;
    const kept = booked
      ? warranties.map((w) => ({ title: w.title, covered: w.covered, length: { ...w.length }, serviceTitle: w.serviceTitle, endsOn: warrantyEndsOn(booked.finishedOn, w.length) }))
      : [];
    this.props = { ...this.props, status: 'issued', version: this.props.version + 1, revision: this.props.reopenedAt ? 2 : 1, issuedAt: now, updatedAt: now, updatedBy: by, warranties: kept };
    this.issued();
  }

  /** Sernus asked the customer to pay by transfer or QRIS (13.1): no cash on this invoice any more. False when it had none. */
  stopCash(): boolean {
    if (!this.props.allowsCash) return false;
    this.props = { ...this.props, allowsCash: false, version: this.props.version + 1 };
    return true;
  }

  /**
   * Sernus reopens a wrong sent invoice (13.1, decided 2026-12-22): once, before any payment was
   * submitted. It goes back to a draft (its lines kept, the warranty copy dropped until it is sent again).
   */
  reopen({ anyPayment, now }: { anyPayment: boolean; now: Date }): void {
    const p = this.props;
    if (p.status !== 'issued' || p.reopenedAt || anyPayment) {
      throw new RuleViolationError('INVOICE_NOT_REOPENABLE', 'Only a sent invoice with no payment, once, can be reopened', { status: p.status, reopened: Boolean(p.reopenedAt), anyPayment });
    }
    this.props = { ...p, status: 'draft', revision: 0, issuedAt: null, version: p.version + 1, reopenedAt: now, warranties: [] };
    this.raise({ type: 'InvoiceReopened', occurredAt: now, payload: { invoiceId: p.id, bookingId: p.bookingId, orgId: p.orgId, customerId: p.customerId } } satisfies InvoiceReopened);
  }

  /** Replaces the draft's lines; false when they are the same. A submitted (or paid) invoice never changes. */
  edit({ lines, ...change }: Change & { lines: readonly InvoiceLineData[] }): boolean {
    if (!MANAGERS.has(change.role)) throw new ForbiddenError('Only the Owner or an Admin edits the invoice');
    if (this.props.status !== 'draft') throw new RuleViolationError('INVOICE_LOCKED', 'A submitted invoice can’t be changed');
    this.check(change.role, change.seenVersion);
    if (sameLines(this.props.lines, lines)) return false;
    checkLines(lines);
    this.props = { ...this.props, lines: lines.map(copy), version: this.props.version + 1, updatedAt: change.now, updatedBy: change.by };
    return true;
  }

  /** The admin fee entry written when the booking completes (9.3): Rp 0 while waived. */
  adminFeeEntry(): { amount: number; waived: boolean } {
    const fee = this.props.adminFee;
    return { amount: fee.waived ? 0 : fee.amount, waived: fee.waived };
  }

  totals() {
    return invoiceTotals(this.props.lines, this.props.adminFee);
  }

  /** What the customer pays (12.5): the total minus a quote's deposit; 0 means nothing is left. */
  balance(): number {
    return this.totals().total - this.props.deposit;
  }

  snapshot(): InvoiceProps {
    return structuredClone(this.props);
  }

  private check(role: ProviderMemberRole, seenVersion: number): void {
    if (!MANAGERS.has(role)) throw new ForbiddenError('Only the Owner or an Admin edits and sends the invoice');
    if (seenVersion !== this.props.version) throw new ConflictError('This invoice was just updated');
  }

  private issued(): void {
    const p = this.props;
    this.raise({
      type: 'InvoiceIssued',
      occurredAt: p.updatedAt,
      payload: { invoiceId: p.id, bookingId: p.bookingId, orgId: p.orgId, customerId: p.customerId, total: this.totals().total, balance: this.balance() },
    } satisfies InvoiceIssued);
  }
}

const notDue = () => new RuleViolationError('INVOICE_NOT_DUE', 'This invoice isn’t waiting for a payment');

const copy = (l: InvoiceLineData): InvoiceLineData => ({ description: l.description, qty: l.qty, unitPrice: l.unitPrice });

const sameLines = (a: readonly InvoiceLineData[], b: readonly InvoiceLineData[]): boolean =>
  a.length === b.length && a.every((l, i) => l.description === b[i]!.description && l.qty === b[i]!.qty && l.unitPrice === b[i]!.unitPrice);

const checkLines = (lines: readonly InvoiceLineData[]): void => {
  if (lines.length === 0 || lines.length > INVOICE_LINES_MAX) throw new RuleViolationError('INVALID_LINES', `An invoice has 1 to ${INVOICE_LINES_MAX} lines`);
  const { subtotal } = invoiceTotals(lines, { amount: 0, waived: true });
  if (subtotal <= 0) throw new RuleViolationError('INVOICE_EMPTY', 'The invoice needs an amount to pay');
  if (subtotal > INVOICE_SUBTOTAL_MAX) throw new RuleViolationError('INVOICE_TOO_LARGE', 'The invoice is over Rp 1.000.000.000', { max: INVOICE_SUBTOTAL_MAX });
};
