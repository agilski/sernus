import { z } from 'zod';
import { BookingChange } from './booking.js';
import { Id, Rupiah, UtcTimestamp } from './common.js';

/** Cash is for standard bookings only; quote deposits and balances are transfer or QRIS. */
export const PaymentMethod = z.enum(['bank_transfer', 'qris', 'cash']);
export type PaymentMethod = z.infer<typeof PaymentMethod>;

/**
 * Draft when the job finishes (only the team sees it, the Owner or an Admin edits it); issued when
 * they submit it: from then on it never changes, and the customer pays it; paid (9.3) once confirmed.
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

/** The Owner or an Admin replaces the draft's lines, sending the `version` they saw. A sent invoice can't change. */
export const EditInvoiceRequest = z.object({ version: z.number().int().nonnegative(), lines: Lines });
export type EditInvoiceRequest = z.infer<typeof EditInvoiceRequest>;

/** Submit (Send invoice): the draft goes to the customer and is locked for good; the app confirms the total first. */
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

/**
 * The final invoice (C03 5, P01 5): lines, Subtotal, the Sernus admin fee row (struck through and
 * "Free" while `adminFeeWaived`), Total. A draft is seen only by the team; `version` goes back with
 * the next draft edit or the Submit.
 */
export const InvoiceView = z.object({
  bookingId: Id,
  status: InvoiceStatus,
  version: z.number().int(),
  lines: z.array(InvoiceLine),
  subtotal: z.number().int(),
  adminFee: z.number().int(),
  adminFeeWaived: z.boolean(),
  adminFeeCharged: z.number().int(),
  total: z.number().int(),
  /** When it was submitted to the customer; null while a draft. */
  issuedAt: UtcTimestamp.nullable(),
  /** When the draft last changed, or when it was submitted. */
  updatedAt: UtcTimestamp,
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
