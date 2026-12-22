import { z } from 'zod';
import { PaymentProof } from './billing.js';
import { BOOKING_REASON_MAX, BookingChange, SeenVersion } from './booking.js';
import { Id, Rupiah, UtcTimestamp } from './common.js';

/**
 * Cancelling a quote booking after its deposit (12.5): only the Owner or an Admin, while Booked. They
 * record who asked. The customer asked: a full, partial (an amount below the deposit) or no refund,
 * under the quote's terms. The provider asked (they can't do the job): always a full refund.
 */
export const RefundAskedBy = z.enum(['customer', 'provider']);
export type RefundAskedBy = z.infer<typeof RefundAskedBy>;

export const RefundChoice = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('full') }),
  z.strictObject({ kind: z.literal('partial'), amount: Rupiah.min(1) }),
  z.strictObject({ kind: z.literal('none') }),
]);
export type RefundChoice = z.infer<typeof RefundChoice>;

const Reason = z.string().trim().min(1).max(BOOKING_REASON_MAX);

/** The reason is the provider's own words, shown to the customer. */
export const CancelWithRefundRequest = z.discriminatedUnion('askedBy', [
  z.strictObject({ version: SeenVersion, askedBy: z.literal('customer'), refund: RefundChoice, reason: Reason }),
  z.strictObject({ version: SeenVersion, askedBy: z.literal('provider'), reason: Reason }),
]);
export type CancelWithRefundRequest = z.infer<typeof CancelWithRefundRequest>;

/** The provider transfers the refund and uploads the proof (a `payment_proof`) within 3 days. */
export const REFUND_DUE_DAYS = 3;
/** The Owner and Admins are reminded 1, 2 and 3 days after the cancel while the proof is missing. */
export const REFUND_REMINDER_DAYS = [1, 2, 3] as const;

const DAY_MS = 86_400_000;
export const refundDueBy = (cancelledAt: Date): Date => new Date(cancelledAt.getTime() + REFUND_DUE_DAYS * DAY_MS);
export const refundReminderTimes = (cancelledAt: Date): Date[] => REFUND_REMINDER_DAYS.map((d) => new Date(cancelledAt.getTime() + d * DAY_MS));

export const RecordRefundRequest = z.strictObject({ proofMediaId: Id });
export type RecordRefundRequest = z.infer<typeof RecordRefundRequest>;

/** none: cancelled with no refund; due: the proof is still missing (`dueBy`); refunded: the proof is in (done, no customer step). */
export const RefundStatus = z.enum(['none', 'due', 'refunded']);
export type RefundStatus = z.infer<typeof RefundStatus>;

/** The refund screen (C06 9c/9d, P03): for the customer and the team. Disagreements are reported to Sernus (13.1). */
export const RefundView = z.object({
  bookingId: Id,
  status: RefundStatus,
  amount: z.number().int(),
  /** The deposit that was paid. */
  deposit: z.number().int(),
  askedBy: RefundAskedBy,
  /** The provider's reason for cancelling (provider-written, not translated). */
  reason: z.string(),
  cancelledAt: UtcTimestamp,
  /** While due: the customer can report it to Sernus from then on. */
  dueBy: UtcTimestamp.nullable(),
  proof: PaymentProof.nullable(),
  refundedAt: UtcTimestamp.nullable(),
});
export type RefundView = z.infer<typeof RefundView>;

/** The booking after the cancel, with its refund. */
export const CancelledWithRefund = BookingChange.extend({ refund: RefundView });
export type CancelledWithRefund = z.infer<typeof CancelledWithRefund>;

/** `error.code` values of 12.5. */
export const RefundErrorCode = z.enum([
  /** Not a quote booking with a paid deposit, still Booked (`details.status`): use the usual cancel. */
  'DEPOSIT_NOT_PAID',
  /** A partial refund must be below the deposit (`details.deposit`); the whole deposit is a full refund. */
  'REFUND_TOO_LARGE',
  /** The refund proof was already uploaded, or nothing is due. */
  'REFUND_DONE',
  /** The final invoice can't be sent below the deposit paid (`details.deposit`). */
  'INVOICE_BELOW_DEPOSIT',
]);
export type RefundErrorCode = z.infer<typeof RefundErrorCode>;
