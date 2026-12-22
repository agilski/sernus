import { z } from 'zod';
import { InvoiceWarranty } from './warranty.js';
import { BookingChange } from './booking.js';
import { Id, Rupiah, UtcTimestamp } from './common.js';
import { MediaStatus } from './media.js';
import { Bank } from './providers.js';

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
 * whole invoice; left out, it is the booked service (quantity × unit price), or a quote job's quote lines (12.5).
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
  /** A quote's deposit already paid (12.5); 0 without one. */
  deposit: z.number().int(),
  /** What the customer pays: Total minus the deposit (never below 0: an invoice can't be sent below the deposit). */
  balance: z.number().int(),
  /** When it was submitted to the customer; null while a draft. */
  issuedAt: UtcTimestamp.nullable(),
  /** When the draft last changed, or when it was submitted. */
  updatedAt: UtcTimestamp,
  /** The warranties covering the booked service, as they were when it was sent; empty on a draft. */
  warranties: z.array(InvoiceWarranty),
});
export type InvoiceView = z.infer<typeof InvoiceView>;

/** The booking after Finish, with the draft invoice. */
export const FinishedJob = BookingChange.extend({ invoice: InvoiceView });
export type FinishedJob = z.infer<typeof FinishedJob>;

/**
 * A payment of the final invoice (9.2). Transfer and QRIS: the customer uploads proof (pending), the
 * Owner or an Admin confirms it (Completed) or rejects it with a reason, and the customer pays again.
 * Cash: the customer taps "I paid in cash" (pending), then only the member who did the job confirms
 * "Cash received" (Completed) or "Not received" (a report to Sernus; the booking stays Finished).
 */
/** voided: Sernus closed it on a report (13.1) and asked the customer to pay again by transfer or QRIS. */
export const PaymentStatus = z.enum(['pending', 'confirmed', 'rejected', 'not_received', 'voided']);
export type PaymentStatus = z.infer<typeof PaymentStatus>;

/** P01 5c Reject sheet. */
export const PaymentRejectReason = z.enum(['amount_mismatch', 'unreadable', 'not_received', 'other']);
export type PaymentRejectReason = z.infer<typeof PaymentRejectReason>;

/** P02 Not received sheet: no cash at all, less than the total, something else. */
export const CashNotReceivedReason = z.enum(['none', 'less', 'other']);
export type CashNotReceivedReason = z.infer<typeof CashNotReceivedReason>;

/** A note to the customer (a rejection) or to Sernus (cash not received): provider-written, not translated. */
export const PAYMENT_NOTE_MAX = 200;

const Note = z
  .string()
  .max(PAYMENT_NOTE_MAX + 200)
  .nullish()
  .transform((n) => (n?.trim() ? n.trim() : null))
  .refine((n) => n === null || n.length <= PAYMENT_NOTE_MAX, { message: `At most ${PAYMENT_NOTE_MAX} characters` });

/**
 * The customer pays the submitted invoice's total: a transfer or QRIS with the uploaded proof
 * (`payment_proof`), or cash ("I paid in cash", standard bookings only, no proof).
 */
export const SubmitPaymentRequest = z.object({ method: PaymentMethod, proofMediaId: Id.optional() });
export type SubmitPaymentRequest = z.infer<typeof SubmitPaymentRequest>;

/** The payment the screen showed (a newer one is never confirmed unseen). */
export const ConfirmPaymentRequest = z.object({ paymentId: Id });
export type ConfirmPaymentRequest = z.infer<typeof ConfirmPaymentRequest>;

export const RejectPaymentRequest = z.object({ paymentId: Id, reason: PaymentRejectReason, note: Note });
export type RejectPaymentRequest = z.infer<typeof RejectPaymentRequest>;

export const CashNotReceivedRequest = z.object({ paymentId: Id, reason: CashNotReceivedReason, note: Note });
export type CashNotReceivedRequest = z.infer<typeof CashNotReceivedRequest>;

/** The uploaded proof: a link while it can be opened (`status` until it is ready). */
export const PaymentProof = z.object({
  id: Id,
  status: MediaStatus,
  url: z.string().nullable(),
  thumbnailUrl: z.string().nullable(),
  urlExpiresAt: UtcTimestamp.nullable(),
});
export type PaymentProof = z.infer<typeof PaymentProof>;

export const PaymentView = z.object({
  id: Id,
  method: PaymentMethod,
  /** What the customer says they paid: the invoice total, or the balance after a quote’s deposit (12.5), or the deposit. */
  amount: z.number().int(),
  status: PaymentStatus,
  proof: PaymentProof.nullable(),
  submittedAt: UtcTimestamp,
  /** When it was confirmed, rejected or reported as not received. */
  decidedAt: UtcTimestamp.nullable(),
  rejection: z.object({ reason: PaymentRejectReason, note: z.string().nullable() }).nullable(),
  cashNotReceived: z.object({ reason: CashNotReceivedReason, note: z.string().nullable() }).nullable(),
});
export type PaymentView = z.infer<typeof PaymentView>;

/**
 * One payment screen (C03 Payment, P01 5b, P02 5): the amount, the methods offered (bank transfer
 * when the business has a main account, QRIS when it has a QR code, cash on standard bookings), where
 * to pay, whether a new payment can be made now, and the payments so far, newest first.
 */
/** What a payment pays (12.3): the final invoice, or a quote's deposit (transfer or QRIS, before the job). */
export const PaymentPurpose = z.enum(['invoice', 'deposit']);
export type PaymentPurpose = z.infer<typeof PaymentPurpose>;

export const PaymentScreen = z.object({
  bookingId: Id,
  purpose: PaymentPurpose,
  amount: z.number().int(),
  methods: z.array(PaymentMethod),
  bank: z.object({ bank: Bank, accountNumber: z.string(), accountHolder: z.string() }).nullable(),
  qris: z.object({ url: z.string(), urlExpiresAt: UtcTimestamp.nullable() }).nullable(),
  canPay: z.boolean(),
  /**
   * When the provider's "Customer didn't pay" report opens: 5 hours after the invoice was sent, or
   * after the last rejection; null while a payment waits, is with Sernus, or once paid.
   */
  customerDidntPayOpensAt: UtcTimestamp.nullable(),
  /** When the customer's "Report a payment problem" opens: 3 hours after the waiting payment was submitted; null when none waits. */
  paymentProblemOpensAt: UtcTimestamp.nullable(),
  /** A deposit's deadline while it is due (no proof waiting); always null for an invoice. */
  dueBy: UtcTimestamp.nullable(),
  payments: z.array(PaymentView),
});
export type PaymentScreen = z.infer<typeof PaymentScreen>;

const HOUR_MS = 3_600_000;
const plusHours = (from: Date, hours: number) => new Date(from.getTime() + hours * HOUR_MS);

/** Stuck payments (9.3): the customer is reminded 1, 2 and 3 hours after the invoice is sent, or after a rejection. */
export const CUSTOMER_PAY_REMINDER_HOURS = [1, 2, 3] as const;
export const CUSTOMER_DIDNT_PAY_AFTER_HOURS = 5;
/** The provider is reminded 1 and 2 hours after a payment is submitted (whoever can confirm it). */
export const PROVIDER_CONFIRM_REMINDER_HOURS = [1, 2] as const;
export const PAYMENT_PROBLEM_AFTER_HOURS = 3;

export const customerPayReminderTimes = (from: Date): Date[] => CUSTOMER_PAY_REMINDER_HOURS.map((h) => plusHours(from, h));
export const customerDidntPayOpensAt = (from: Date): Date => plusHours(from, CUSTOMER_DIDNT_PAY_AFTER_HOURS);
export const providerConfirmReminderTimes = (submittedAt: Date): Date[] => PROVIDER_CONFIRM_REMINDER_HOURS.map((h) => plusHours(submittedAt, h));
export const paymentProblemOpensAt = (submittedAt: Date): Date => plusHours(submittedAt, PAYMENT_PROBLEM_AFTER_HOURS);

/** The booking after a confirmed payment (Completed), with the payment screen as now. */
export const PaidJob = BookingChange.extend({ payment: PaymentScreen });
export type PaidJob = z.infer<typeof PaidJob>;
