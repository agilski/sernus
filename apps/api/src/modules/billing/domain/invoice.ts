import { INVOICE_LINES_MAX, INVOICE_SUBTOTAL_MAX, invoiceTotals, type InvoiceStatus, type ProviderMemberRole } from '@sernus/contracts';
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
  /** 0 while a draft; 1 when sent, one more for each edit after that. */
  revision: number;
  lines: InvoiceLineData[];
  /** When it was sent (revision 1); null while a draft. */
  issuedAt: Date | null;
  /** When it last changed (the draft) or the current revision was sent, and by whom. */
  updatedAt: Date;
  updatedBy: string;
}

/** Each sent revision of the final invoice, ids and amounts only (the lines stay in billing). */
export type InvoiceIssued = DomainEvent<'InvoiceIssued', { invoiceId: string; bookingId: string; orgId: string; customerId: string; revision: number; total: number }>;

const MANAGERS: ReadonlySet<ProviderMemberRole> = new Set(['owner', 'admin']);

type Change = { by: string; role: ProviderMemberRole; seenVersion: number; now: Date };

/**
 * The final invoice of a booking (9.1): a draft when the job finishes, which only the team sees;
 * the Owner or an Admin edits it and sends it (revision 1). After that each edit before payment is
 * a new revision, sent at once ("Invoice updated by provider"). Locked once paid (9.3).
 */
export class Invoice extends AggregateRoot {
  private constructor(private props: InvoiceProps) {
    super();
  }

  static draft(input: Pick<InvoiceProps, 'id' | 'bookingId' | 'orgId' | 'customerId' | 'adminFee' | 'lines'> & { by: string; now: Date }): Invoice {
    const { by, now, ...rest } = input;
    checkLines(rest.lines);
    return new Invoice({ ...rest, lines: rest.lines.map(copy), status: 'draft', version: 0, revision: 0, issuedAt: null, updatedAt: now, updatedBy: by });
  }

  static restore(props: InvoiceProps): Invoice {
    return new Invoice({ ...props, lines: props.lines.map(copy) });
  }

  /** Send invoice: the draft goes to the customer as revision 1. */
  send({ by, role, seenVersion, now }: Change): void {
    this.check(role, seenVersion);
    if (this.props.status !== 'draft') throw new RuleViolationError('INVOICE_SENT', 'The invoice was already sent');
    this.props = { ...this.props, status: 'issued', version: this.props.version + 1, revision: 1, issuedAt: now, updatedAt: now, updatedBy: by };
    this.issued();
  }

  /** Replaces the lines: in place while a draft, else a new revision sent at once. False when they are the same. */
  edit({ lines, ...change }: Change & { lines: readonly InvoiceLineData[] }): boolean {
    if (!MANAGERS.has(change.role)) throw new ForbiddenError('Only the Owner or an Admin edits the invoice');
    if (this.props.status === 'paid') throw new RuleViolationError('INVOICE_LOCKED', 'A paid invoice can’t be changed');
    this.check(change.role, change.seenVersion);
    if (sameLines(this.props.lines, lines)) return false;
    checkLines(lines);
    const sent = this.props.status === 'issued';
    this.props = {
      ...this.props,
      lines: lines.map(copy),
      version: this.props.version + 1,
      revision: sent ? this.props.revision + 1 : 0,
      updatedAt: change.now,
      updatedBy: change.by,
    };
    if (sent) this.issued();
    return true;
  }

  totals() {
    return invoiceTotals(this.props.lines, this.props.adminFee);
  }

  snapshot(): InvoiceProps {
    return { ...this.props, adminFee: { ...this.props.adminFee }, lines: this.props.lines.map(copy) };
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
      payload: { invoiceId: p.id, bookingId: p.bookingId, orgId: p.orgId, customerId: p.customerId, revision: p.revision, total: this.totals().total },
    } satisfies InvoiceIssued);
  }
}

const copy = (l: InvoiceLineData): InvoiceLineData => ({ description: l.description, qty: l.qty, unitPrice: l.unitPrice });

const sameLines = (a: readonly InvoiceLineData[], b: readonly InvoiceLineData[]): boolean =>
  a.length === b.length && a.every((l, i) => l.description === b[i]!.description && l.qty === b[i]!.qty && l.unitPrice === b[i]!.unitPrice);

const checkLines = (lines: readonly InvoiceLineData[]): void => {
  if (lines.length === 0 || lines.length > INVOICE_LINES_MAX) throw new RuleViolationError('INVALID_LINES', `An invoice has 1 to ${INVOICE_LINES_MAX} lines`);
  const { subtotal } = invoiceTotals(lines, { amount: 0, waived: true });
  if (subtotal <= 0) throw new RuleViolationError('INVOICE_EMPTY', 'The invoice needs an amount to pay');
  if (subtotal > INVOICE_SUBTOTAL_MAX) throw new RuleViolationError('INVOICE_TOO_LARGE', 'The invoice is over Rp 1.000.000.000', { max: INVOICE_SUBTOTAL_MAX });
};
