import { z } from 'zod';
import { PaymentProof } from './billing.js';
import { BookingReference, Id, Rupiah, UtcTimestamp } from './common.js';
import { LocalDate } from './providers.js';

/**
 * Reports and disputes (roadmap 13.1, decided 2026-12-22). A customer reports a booking or quote, a
 * chat, a provider profile or, from Help, something with no subject; a provider's team reports a job.
 * Cash "Not received" opens one by itself. Each gets a reference (RPT-YYMM-NNNN) and a status; Sernus
 * replies, asks the other side (the counterpart) to act, asks a provider to refund, and resolves it.
 */

/** RPT-YYMM-NNNN: the month it was sent and a counter per month (5 digits past 9999), like bookings. */
export const ReportReference = z.string().regex(/^RPT-\d{4}-\d{4,5}$/);

export const ReportSubject = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('booking'), bookingId: Id }),
  z.strictObject({ kind: z.literal('chat'), threadId: Id }),
  z.strictObject({ kind: z.literal('provider'), orgId: Id }),
  /** From Help: not tied to a booking, chat or provider. */
  z.strictObject({ kind: z.literal('none') }),
]);
export type ReportSubject = z.infer<typeof ReportSubject>;
export type ReportSubjectKind = ReportSubject['kind'];

export const ReportReason = z.enum([
  // A customer, about a booking or quote
  'no_show',
  'refund_disagreement',
  'poor_work',
  'payment_problem',
  // A customer, about a chat
  'rude_messages',
  'pay_outside',
  'spam',
  // A customer, about a provider profile
  'fake_business',
  'wrong_information',
  // A provider's team, about a job
  'customer_not_there',
  'customer_didnt_pay',
  'rude_customer',
  'wrong_invoice',
  // Opened by the cash "Not received" (billing), never sent from a form
  'cash_not_received',
  // Anywhere
  'other',
]);
export type ReportReason = z.infer<typeof ReportReason>;

/** Who reports: a customer, or a provider's staff about one of their jobs. */
export type ReporterSide = 'customer' | 'provider';

/** The reasons each form offers (C09, P11). Cash not received comes only from billing. */
export const REPORT_REASONS: Record<ReporterSide, Partial<Record<ReportSubjectKind, readonly ReportReason[]>>> = {
  customer: {
    booking: ['no_show', 'refund_disagreement', 'poor_work', 'payment_problem', 'other'],
    chat: ['rude_messages', 'pay_outside', 'spam', 'other'],
    provider: ['fake_business', 'wrong_information', 'other'],
    none: ['other'],
  },
  provider: {
    booking: ['customer_not_there', 'customer_didnt_pay', 'rude_customer', 'wrong_invoice', 'other'],
  },
};

/** The payment cases: Sernus can ask the customer to pay by transfer or QRIS, or mark the payment received. */
export const PAYMENT_CASE_REASONS: readonly ReportReason[] = ['cash_not_received', 'customer_didnt_pay', 'payment_problem'];

export const REPORT_TEXT_MAX = 2000;
export const REPORT_FILES_MAX = 5;
/** A finished booking (Completed or Cancelled) can be reported for 30 days; ongoing ones any time. */
export const REPORT_WINDOW_DAYS = 30;
/** At most one open report per person and subject; from Help (no subject), 3 open at a time. */
export const OPEN_HELP_REPORTS_MAX = 3;

const Text = z.string().trim().min(1).max(REPORT_TEXT_MAX);
/** Photos or screenshots (`report_file` uploads of the sender), optional. */
const Files = z.array(Id).max(REPORT_FILES_MAX).default([]);

/** C09 Report / Details, P11 Report / From a job. */
export const OpenReportRequest = z.strictObject({
  subject: ReportSubject,
  reason: ReportReason.exclude(['cash_not_received']),
  text: Text,
  mediaIds: Files,
});
export type OpenReportRequest = z.infer<typeof OpenReportRequest>;

/**
 * sent → reviewing (Sernus picked it up) → waiting (on the counterpart: the provider for a customer's
 * report, the customer for a provider's) → resolved. Sernus may go back to reviewing (a missed refund
 * date does too). The client words `waiting` by side ("Waiting on the provider").
 */
export const ReportStatus = z.enum(['sent', 'reviewing', 'waiting', 'resolved']);
export type ReportStatus = z.infer<typeof ReportStatus>;

/** The two threads with Sernus: the reporter's, and the counterpart's once they are asked to act. */
export const ReportThread = z.enum(['reporter', 'counterpart']);
export type ReportThread = z.infer<typeof ReportThread>;

export const ReportFile = PaymentProof;
export type ReportFile = z.infer<typeof ReportFile>;

export const ReportMessage = z.object({
  id: Id,
  /** Sernus, or the person on this thread (the reader, in their own views). */
  from: z.enum(['sernus', 'reporter', 'counterpart']),
  text: z.string(),
  files: z.array(ReportFile),
  at: UtcTimestamp,
});
export type ReportMessage = z.infer<typeof ReportMessage>;

/** A reply to Sernus on the reader's own thread. */
export const ReportReplyRequest = z.strictObject({ text: Text, mediaIds: Files });
export type ReportReplyRequest = z.infer<typeof ReportReplyRequest>;

/**
 * Sernus asks a provider to refund the customer by a date (provider's calendar). requested → refunded
 * (the provider's proof) or missed (no proof by the end of the date: back to Sernus) → sernus_paid
 * (Sernus's own proof; the amount goes onto the provider's next admin fee statement, 13.2).
 */
export const RefundRequestStatus = z.enum(['requested', 'refunded', 'missed', 'sernus_paid']);
export type RefundRequestStatus = z.infer<typeof RefundRequestStatus>;

/** The latest pay-by date Sernus can set, counted from today on the provider's calendar. */
export const REFUND_REQUEST_DAYS_MAX = 30;

export const RefundRequestView = z.object({
  status: RefundRequestStatus,
  amount: z.number().int(),
  /** The last day to refund, on the provider's calendar. */
  payBy: LocalDate,
  /** The end of that day (UTC): the reminders and the miss count from it. */
  dueAt: UtcTimestamp,
  proof: PaymentProof.nullable(),
  /** When the provider (refunded) or Sernus (sernus_paid) uploaded the proof. */
  paidAt: UtcTimestamp.nullable(),
});
export type RefundRequestView = z.infer<typeof RefundRequestView>;

/** What the report is about, as the reader may see it. */
export const ReportAbout = z.object({
  kind: z.enum(['booking', 'chat', 'provider', 'none']),
  bookingId: Id.nullable(),
  referenceNo: BookingReference.nullable(),
  threadId: Id.nullable(),
  orgId: Id.nullable(),
  businessName: z.string().nullable(),
});
export type ReportAbout = z.infer<typeof ReportAbout>;

/** C09 My reports (customers); P11 Reports (the Owner and Admins, and staff for their own). */
export const ReportSummary = z.object({
  id: Id,
  reference: ReportReference,
  reason: ReportReason,
  status: ReportStatus,
  about: ReportAbout,
  sentAt: UtcTimestamp,
  /** Whether the reader sent it or was asked to act on it. */
  role: z.enum(['reporter', 'counterpart']),
});
export type ReportSummary = z.infer<typeof ReportSummary>;

/** C09 Report Detail, P11 Report Detail: only the reader's own thread. */
export const ReportView = ReportSummary.extend({
  /** The reporter's words and files; a counterpart sees them only on a cash-not-received report (the facts). */
  text: z.string().nullable(),
  files: z.array(ReportFile),
  messages: z.array(ReportMessage),
  refundRequest: RefundRequestView.nullable(),
  resolvedAt: UtcTimestamp.nullable(),
  /** Sernus's closing note. */
  resolution: z.string().nullable(),
  /** Whether the reader may still reply (not resolved, and a counterpart only once asked). */
  canReply: z.boolean(),
});
export type ReportView = z.infer<typeof ReportView>;

/** Proof that the provider refunded the customer (their own `payment_proof`). */
export const ReportRefundProofRequest = z.strictObject({ proofMediaId: Id });
export type ReportRefundProofRequest = z.infer<typeof ReportRefundProofRequest>;

// ---- Sernus admin (S01 Reports) ----

export const AdminReportFilter = z.strictObject({
  /** open = everything not resolved (the default), oldest first; resolved newest first. */
  status: z.enum(['open', 'sent', 'reviewing', 'waiting', 'resolved']).default('open'),
  /** Only reports whose refund request missed its date. */
  missed: z.stringbool().optional(),
});
export type AdminReportFilter = z.infer<typeof AdminReportFilter>;

export const AdminReportSummary = z.object({
  id: Id,
  reference: ReportReference,
  reason: ReportReason,
  status: ReportStatus,
  reporterSide: z.enum(['customer', 'provider']),
  about: ReportAbout,
  sentAt: UtcTimestamp,
  refundStatus: RefundRequestStatus.nullable(),
});
export type AdminReportSummary = z.infer<typeof AdminReportSummary>;

export const AdminReportMessage = ReportMessage.extend({ thread: ReportThread });
export type AdminReportMessage = z.infer<typeof AdminReportMessage>;

/** For the payment cases: the invoice's payments as billing keeps them. */
export const AdminPaymentFacts = z.object({
  invoiceStatus: z.enum(['draft', 'issued', 'paid']).nullable(),
  amountDue: z.number().int().nullable(),
  payments: z.array(
    z.object({
      id: Id,
      method: z.enum(['bank_transfer', 'qris', 'cash']),
      status: z.enum(['pending', 'confirmed', 'rejected', 'not_received', 'voided']),
      amount: z.number().int(),
      submittedAt: UtcTimestamp,
      decidedAt: UtcTimestamp.nullable(),
    }),
  ),
  /** Whether the invoice can still be reopened (once, before any payment is submitted). */
  canReopenInvoice: z.boolean(),
});
export type AdminPaymentFacts = z.infer<typeof AdminPaymentFacts>;

export const AdminReportView = AdminReportSummary.extend({
  version: z.number().int(),
  reporterId: Id,
  /** The customer (provider's report) or the provider business (customer's report); null from Help. */
  counterpart: z.object({ kind: z.enum(['customer', 'provider']), id: Id }).nullable(),
  counterpartAsked: z.boolean(),
  text: z.string(),
  files: z.array(ReportFile),
  messages: z.array(AdminReportMessage),
  refundRequest: RefundRequestView.nullable(),
  payment: AdminPaymentFacts.nullable(),
  resolvedAt: UtcTimestamp.nullable(),
  resolution: z.string().nullable(),
});
export type AdminReportView = z.infer<typeof AdminReportView>;

/** Every Sernus action names the version it saw: two admins can't both act on one copy. */
const Seen = z.number().int().nonnegative();

export const AdminReportVersion = z.strictObject({ version: Seen });
export type AdminReportVersion = z.infer<typeof AdminReportVersion>;

/** A message to the reporter, or to the counterpart (asking them to act the first time). */
export const AdminReportMessageRequest = z.strictObject({ version: Seen, to: ReportThread, text: Text, mediaIds: Files });
export type AdminReportMessageRequest = z.infer<typeof AdminReportMessageRequest>;

export const AdminRefundRequest = z.strictObject({ version: Seen, amount: Rupiah.min(1), payBy: LocalDate, text: Text });
export type AdminRefundRequest = z.infer<typeof AdminRefundRequest>;

/** Sernus refunded the customer itself after a missed date (Sernus's own `payment_proof`). */
export const AdminSernusRefundRequest = z.strictObject({ version: Seen, proofMediaId: Id });
export type AdminSernusRefundRequest = z.infer<typeof AdminSernusRefundRequest>;

/**
 * The payment cases. ask_to_pay: the waiting or not-received payment is voided and the customer pays
 * again by transfer or QRIS (no cash on this invoice any more). mark_received: Sernus confirms the open
 * payment; the booking completes and the admin fee entry is written. `paymentId` is the open payment
 * Sernus looked at (null: none was open); if another one is open now the action is refused (409).
 */
export const AdminPaymentAction = z.strictObject({ version: Seen, action: z.enum(['ask_to_pay', 'mark_received']), paymentId: Id.nullable() });
export type AdminPaymentAction = z.infer<typeof AdminPaymentAction>;

export const AdminResolveRequest = z.strictObject({ version: Seen, note: z.string().trim().min(1).max(1000) });
export type AdminResolveRequest = z.infer<typeof AdminResolveRequest>;

/** A chat message as Sernus reads it inside a report (chats are visible only there). */
export const AdminChatLine = z.object({
  id: Id,
  from: z.enum(['customer', 'provider', 'system']),
  /** Staff name for a provider message; null otherwise. */
  senderName: z.string().nullable(),
  text: z.string().nullable(),
  photoCount: z.number().int(),
  at: UtcTimestamp,
});
export type AdminChatLine = z.infer<typeof AdminChatLine>;

export const AdminReportChat = z.object({ threadId: Id.nullable(), lines: z.array(AdminChatLine) });
export type AdminReportChat = z.infer<typeof AdminReportChat>;

export const ReportErrorCode = z.enum([
  'REASON_NOT_ALLOWED',
  'REPORT_OPEN',
  'TOO_MANY_REPORTS',
  'REPORT_WINDOW_CLOSED',
  'NOT_YET',
  'REPORT_RESOLVED',
  'NOT_ASKED',
  'NO_COUNTERPART',
  'REFUND_REQUESTED',
  'NO_REFUND_REQUEST',
  'REFUND_NOT_MISSED',
  'PAY_BY_INVALID',
  'NOT_PAYMENT_CASE',
  'NO_OPEN_PAYMENT',
  'NOT_WRONG_INVOICE',
  'INVOICE_NOT_REOPENABLE',
  'INVALID_FILE',
]);
export type ReportErrorCode = z.infer<typeof ReportErrorCode>;
