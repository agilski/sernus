import { z } from 'zod';
import { BookingChange } from './booking.js';
import { Id, Rupiah, UtcTimestamp } from './common.js';

/** Cash is for standard bookings only; quote deposits and balances are transfer or QRIS. */
export const PaymentMethod = z.enum(['bank_transfer', 'qris', 'cash']);
export type PaymentMethod = z.infer<typeof PaymentMethod>;

/**
 * Draft when the job finishes (the customer doesn't see it); issued when the Owner or an Admin sends
 * it (each edit after that is a new revision); paid locks it (9.3).
 */
export const InvoiceStatus = z.enum(['draft', 'issued', 'paid']);
export type InvoiceStatus = z.infer<typeof InvoiceStatus>;

export const INVOICE_LINES_MAX = 20;
export const INVOICE_LINE_QTY_MAX = 999;
export const INVOICE_LINE_PRICE_MAX = 100_000_000;
export const INVOICE_DESCRIPTION_MAX = 120;
/** A whole invoice's subtotal stays within Rp 1 billion. */
export const INVOICE_SUBTOTAL_MAX = 1_000_000_000;

/** A line the provider writes: not translated (provider-written content). */
export const InvoiceLineInput = z.object({
  description: z.string().trim().min(1).max(INVOICE_DESCRIPTION_MAX),
  qty: z.number().int().min(1).max(INVOICE_LINE_QTY_MAX),
  unitPrice: Rupiah.max(INVOICE_LINE_PRICE_MAX),
});
export type InvoiceLineInput = z.infer<typeof InvoiceLineInput>;

const Lines = z.array(InvoiceLineInput).min(1).max(INVOICE_LINES_MAX);

/**
 * On progress → Finished, which drafts the final invoice. `lines` (the Owner or an Admin only) are the
 * whole invoice; left out, it is the booked service (quantity × unit price).
 */
export const FinishJobRequest = z.object({ version: z.number().int().nonnegative(), lines: Lines.optional() });
export type FinishJobRequest = z.infer<typeof FinishJobRequest>;

/**
 * The Owner or an Admin replaces the lines before payment, sending the `version` they saw: the draft
 * changes in place; a sent invoice gets a new revision, sent at once.
 */
export const EditInvoiceRequest = z.object({ version: z.number().int().nonnegative(), lines: Lines });
export type EditInvoiceRequest = z.infer<typeof EditInvoiceRequest>;

/** Send invoice: the draft goes to the customer as revision 1. */
export const SendInvoiceRequest = z.object({ version: z.number().int().nonnegative() });
export type SendInvoiceRequest = z.infer<typeof SendInvoiceRequest>;

/** Subtotal, the admin fee charged (Rp 0 while waived) and Total, in whole Rupiah. */
export const invoiceTotals = (lines: readonly { qty: number; unitPrice: number }[], adminFee: { amount: number; waived: boolean }) => {
  const subtotal = lines.reduce((sum, l) => sum + l.qty * l.unitPrice, 0);
  const adminFeeCharged = adminFee.waived ? 0 : adminFee.amount;
  return { subtotal, adminFeeCharged, total: subtotal + adminFeeCharged };
};

export const InvoiceLine = z.object({ description: z.string(), qty: z.number().int(), unitPrice: z.number().int(), amount: z.number().int() });
export type InvoiceLine = z.infer<typeof InvoiceLine>;

export const InvoiceRevision = z.object({ revision: z.number().int(), issuedAt: UtcTimestamp, lines: z.array(InvoiceLine), subtotal: z.number().int(), total: z.number().int() });
export type InvoiceRevision = z.infer<typeof InvoiceRevision>;

/**
 * The final invoice (C03 5, P01 5): lines, Subtotal, the Sernus admin fee row (struck through and
 * "Free" while `adminFeeWaived`), Total. A draft (revision 0) is seen only by the team.
 * `updatedByProvider` shows "Invoice updated by provider"; `earlier` holds the previous sent
 * revisions, newest first. `version` goes back with the next edit or send.
 */
export const InvoiceView = z.object({
  bookingId: Id,
  status: InvoiceStatus,
  version: z.number().int(),
  revision: z.number().int(),
  lines: z.array(InvoiceLine),
  subtotal: z.number().int(),
  adminFee: z.number().int(),
  adminFeeWaived: z.boolean(),
  adminFeeCharged: z.number().int(),
  total: z.number().int(),
  /** When it was sent to the customer (revision 1); null while a draft. */
  issuedAt: UtcTimestamp.nullable(),
  /** When this revision was sent, or the draft last changed. */
  updatedAt: UtcTimestamp,
  updatedByProvider: z.boolean(),
  earlier: z.array(InvoiceRevision),
});
export type InvoiceView = z.infer<typeof InvoiceView>;

/** The booking after Finish, with the draft invoice. */
export const FinishedJob = BookingChange.extend({ invoice: InvoiceView });
export type FinishedJob = z.infer<typeof FinishedJob>;

export const RecordPaymentRequest = z.object({
  method: PaymentMethod,
  amount: Rupiah,
  proofMediaId: Id.optional(),
});
