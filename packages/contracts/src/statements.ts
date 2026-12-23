import { z } from 'zod';
import { PaymentProof } from './billing.js';
import { Id, Rupiah, UtcTimestamp } from './common.js';
import { LocalDate } from './providers.js';

/**
 * Admin fee statements (roadmap 13.2, decided 2026-12-23). On the 1st (WIB), each business with a
 * completed booking or a Sernus-paid refund in the month before gets a statement: the admin fees of
 * those bookings (Rp 0 while waived) plus the refunds Sernus paid for it (owed even while fees are
 * waived). Due by the end of the 15th; nothing due → Waived. The Owner or an Admin uploads the transfer
 * proof; Sernus marks it paid or rejects it with a reason. Unpaid after the 15th it is overdue; 7 days
 * after the due date the business's bookings pause until it is paid.
 */

/** ADM-YYMM-NNNN: the month the fees are for and a counter per month (5 digits past 9999). */
export const StatementReference = z.string().regex(/^ADM-\d{4}-\d{4,5}$/);

/** The calendar month the fees are for, on the WIB calendar. */
export const StatementMonth = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
export type StatementMonth = z.infer<typeof StatementMonth>;

/** Day of the following month a statement is due (end of that day, WIB). */
export const STATEMENT_DUE_DAY = 15;
/** Days of the following month the Owner and Admins are reminded (09:00 WIB) while nothing was sent. */
export const STATEMENT_REMINDER_DAYS = [12, 15] as const;
/** Days after the due date that bookings pause while it is still unpaid. */
export const STATEMENT_PAUSE_DAYS = 7;

/**
 * waived: nothing due. due: waiting for the transfer. proof_sent: waiting for Sernus's check (no
 * overdue warning or pause meanwhile). overdue: unpaid after the due date. paid: done.
 */
export const StatementStatus = z.enum(['waived', 'due', 'proof_sent', 'overdue', 'paid']);
export type StatementStatus = z.infer<typeof StatementStatus>;

export const StatementSummary = z.object({
  id: Id,
  reference: StatementReference,
  month: StatementMonth,
  status: StatementStatus,
  /** Fees plus Sernus-paid refunds: what to transfer. */
  amountDue: Rupiah,
  feesTotal: Rupiah,
  /** Completed bookings in the month, waived ones included. */
  bookingCount: z.number().int().nonnegative(),
  sernusRefundsTotal: Rupiah,
  dueOn: LocalDate,
  issuedAt: UtcTimestamp,
  paidAt: UtcTimestamp.nullable(),
  /** This statement keeps the business's bookings paused (unpaid 7 days past the due date). */
  bookingsPaused: z.boolean(),
});
export type StatementSummary = z.infer<typeof StatementSummary>;

/** One line: a completed booking's admin fee, or a refund Sernus paid to a customer for the business. */
export const StatementLine = z.object({
  kind: z.enum(['admin_fee', 'sernus_refund']),
  /** The booking (admin fee) or the report's booking; null for a refund on a report with no booking. */
  bookingId: Id.nullable(),
  /** The report a Sernus-paid refund came from. */
  reportId: Id.nullable(),
  /** SRN-… for an admin fee, RPT-… for a refund. */
  reference: z.string(),
  /** The booked service's title (admin fee lines). */
  title: z.string().nullable(),
  amount: Rupiah,
  waived: z.boolean(),
  /** Completed (admin fee) or refunded by Sernus. */
  at: UtcTimestamp,
});
export type StatementLine = z.infer<typeof StatementLine>;

/** Where to transfer: Sernus's bank account (server settings). Null when not set up. */
export const SernusPayTo = z.object({ bankName: z.string(), accountNumber: z.string(), accountHolder: z.string() });
export type SernusPayTo = z.infer<typeof SernusPayTo>;

export const StatementView = StatementSummary.extend({
  version: z.number().int().nonnegative(),
  lines: z.array(StatementLine),
  /** While something is still to pay (due, proof sent, overdue). */
  payTo: SernusPayTo.nullable(),
  proof: PaymentProof.nullable(),
  proofSentAt: UtcTimestamp.nullable(),
  /** Sernus's reason when it rejected the last proof (cleared by a new one). */
  rejection: z.object({ reason: z.string(), at: UtcTimestamp }).nullable(),
  overdueSince: UtcTimestamp.nullable(),
  bookingsPausedAt: UtcTimestamp.nullable(),
});
export type StatementView = z.infer<typeof StatementView>;

/** P12 Admin fees (the Owner and Admins), with the P01 banner: the oldest statement overdue or pausing bookings. */
export const ProviderStatements = z.object({
  banner: z.object({ kind: z.enum(['overdue', 'paused']), statementId: Id, reference: StatementReference, dueOn: LocalDate }).nullable(),
  statements: z.array(StatementSummary),
});
export type ProviderStatements = z.infer<typeof ProviderStatements>;

const Seen = z.number().int().nonnegative();

/** The transfer proof (the uploader's own `payment_proof`), naming the version seen. */
export const SubmitStatementProofRequest = z.strictObject({ version: Seen, proofMediaId: Id });
export type SubmitStatementProofRequest = z.infer<typeof SubmitStatementProofRequest>;

/** S01 Commission: newest month first; filter by status and month. */
export const AdminStatementFilter = z.object({ status: StatementStatus.optional(), month: StatementMonth.optional() });
export type AdminStatementFilter = z.infer<typeof AdminStatementFilter>;

export const AdminStatementSummary = StatementSummary.extend({ orgId: Id, businessName: z.string().nullable() });
export type AdminStatementSummary = z.infer<typeof AdminStatementSummary>;

export const AdminStatementView = StatementView.extend({ orgId: Id, businessName: z.string().nullable() });
export type AdminStatementView = z.infer<typeof AdminStatementView>;

/** Mark paid, or remind by hand: the version Sernus saw. */
export const AdminStatementVersion = z.strictObject({ version: Seen });
export type AdminStatementVersion = z.infer<typeof AdminStatementVersion>;

/** The proof is wrong (amount, unreadable, not received): back to due or overdue, the business is told why. */
export const AdminRejectStatementProof = z.strictObject({ version: Seen, reason: z.string().trim().min(1).max(500) });
export type AdminRejectStatementProof = z.infer<typeof AdminRejectStatementProof>;
