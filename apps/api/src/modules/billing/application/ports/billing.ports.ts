import type { Bank, BookingChange, BookingStatus, BookingType, CancelWithRefundRequest, PaymentProof, ProviderMemberRole, RefundAskedBy } from '@sernus/contracts';
import type { MemberContext } from '../../../../shared/application/access/provider-policy.js';
import type { Invoice, WarrantyTermsData } from '../../domain/invoice.js';
import type { Payment } from '../../domain/payment.js';
import type { Refund } from '../../domain/refund.js';
import type { DomainEvent } from '../../../../shared/domain/domain-event.js';

/** Invoices with their lines (the draft's, then the submitted ones); the submit puts InvoiceIssued in the outbox. */
export interface InvoiceRepository {
  /** The draft, joining the caller's transaction (the booking's Finish). */
  create(invoice: Invoice): Promise<void>;
  get(bookingId: string): Promise<Invoice | null>;
  /**
   * Locks the booking's invoice row until the caller's transaction ends (SELECT … FOR UPDATE), so a
   * customer's payment and Sernus's changes from a report take turns. Call it first, inside the unit of work.
   */
  lock(bookingId: string): Promise<void>;
  /** The change (a draft edit or the submit), only if the invoice is still at `seenVersion` and a draft; false otherwise. */
  save(invoice: Invoice, seenVersion: number): Promise<boolean>;
  /** A submitted invoice's change (paid), only if still at `seenVersion`; false otherwise. Its events go to the outbox. */
  update(invoice: Invoice, seenVersion: number): Promise<boolean>;
  /** Sernus reopened it (13.1): only if still at `seenVersion`, sent and never reopened; false otherwise. */
  reopen(invoice: Invoice, seenVersion: number): Promise<boolean>;
}
export const INVOICE_REPOSITORY = Symbol('InvoiceRepository');

/** A job that is finishing, as booking hands it over to write its invoice. */
export interface FinishingJob {
  bookingId: string;
  orgId: string;
  customerId: string;
  type: BookingType;
  /**
   * What was booked, in order: a Book Now booking's 1–5 services (15.3), or a quote job's one
   * service; none for a custom quote request (12.1). Their warranties go on the invoice once it is sent.
   */
  services: { listingId: string; title: string; quantity: number; unitPrice: number }[];
  adminFee: { amount: number; waived: boolean };
  /** A quote job's accepted quote lines (12.5): the invoice starts from them; null on a standard job. */
  quoteLines: { description: string; qty: number; unitPrice: number }[] | null;
  /** A quote's deposit already paid (12.5); 0 without one. */
  depositPaid: number;
  by: string;
  role: ProviderMemberRole;
  now: Date;
}

/** Booking, for billing (billing imports booking, never the other way). */
export interface BillingJobs {
  /** On progress → Finished; `issue` runs in the same transaction, after the booking's checks. */
  finish(member: MemberContext, bookingId: string, version: number, issue: (job: FinishingJob) => Promise<void>): Promise<BookingChange>;
  /** The member is the booking's operator now (the one on the job). */
  onTheJob(member: MemberContext, bookingId: string): Promise<boolean>;
  /** Finished → Completed (a proof: the Owner or an Admin; cash: the member on the job); `record` runs in the same transaction. */
  complete(member: MemberContext, bookingId: string, via: 'proof' | 'cash', record: () => Promise<void>): Promise<BookingChange>;
  /** Sernus marked the payment received on a report (13.1): Finished → Completed, `record` in the same transaction. */
  completeBySernus(bookingId: string, record: () => Promise<void>): Promise<BookingChange>;
}
export const BILLING_JOBS = Symbol('BillingJobs');

/** The catalog's warranties (11.2): a business's warranties covering a service, oldest first. */
export interface BillingWarranties {
  forService(orgId: string, listingId: string): Promise<WarrantyTermsData[]>;
}
export const BILLING_WARRANTIES = Symbol('BillingWarranties');

/** A business's time zone (providers), for the day a job finished on its calendar. */
export interface ProviderTimeZones {
  timeZoneOf(orgId: string): Promise<string>;
}
export const PROVIDER_TIME_ZONES = Symbol('ProviderTimeZones');

/** Payments of invoices; their events go to the outbox with each write. */
export interface PaymentRepository {
  /** A new payment; false when the invoice already has an open one (a concurrent submit). */
  create(payment: Payment): Promise<boolean>;
  get(id: string): Promise<Payment | null>;
  /** An invoice's payments, newest first. */
  ofInvoice(invoiceId: string): Promise<Payment[]>;
  /** A booking's deposit payments (12.3), newest first. */
  ofDeposit(bookingId: string): Promise<Payment[]>;
  /** A decision, only if the payment is still open (pending, or not received for Sernus); false otherwise. */
  save(payment: Payment): Promise<boolean>;
}
export const PAYMENT_REPOSITORY = Symbol('PaymentRepository');

/** A quote's deposit as the booking keeps it (12.3); `dueBy` is null while a proof waits or once paid. */
export interface DepositFacts {
  bookingId: string;
  orgId: string;
  customerId: string;
  status: BookingStatus;
  amount: number;
  dueBy: Date | null;
  proofWaiting: boolean;
  paidAt: Date | null;
  /** 6 hours before the first day: the provider's last reminder of a waiting proof. */
  latest: Date;
}

/**
 * Booking's deposit (12.3), for billing: the booking keeps the deadline and moves; billing owns the
 * payment. Each change checks the booking's rules first, then runs `record` in the same transaction.
 */
export interface BillingDeposits {
  of(bookingId: string): Promise<DepositFacts | null>;
  /** The customer sent a proof: the deadline pauses (refused when overdue or one already waits). */
  proofSubmitted(customerId: string, bookingId: string, record: () => Promise<void>): Promise<void>;
  /** The Owner or an Admin confirmed it: Deposit due → Booked. */
  confirmed(member: MemberContext, bookingId: string, record: () => Promise<void>): Promise<BookingChange>;
  /** Rejected: due again with a fresh deadline, or cancelled (days freed) when no time is left. */
  rejected(member: MemberContext, bookingId: string, record: () => Promise<void>): Promise<'due' | 'cancelled'>;
  /** Cancel after the deposit (12.5), by the Owner or an Admin at the version they saw; `open` writes the refund in the same transaction. */
  cancelWithRefund(member: MemberContext, bookingId: string, body: CancelWithRefundRequest, open: (refund: RefundToOpen) => Promise<void>): Promise<BookingChange>;
}

/** What the cancel hands billing to open the refund (12.5). */
export interface RefundToOpen {
  bookingId: string;
  orgId: string;
  customerId: string;
  deposit: number;
  amount: number;
  askedBy: RefundAskedBy;
  reason: string;
  by: string;
  now: Date;
}

/** Refunds (12.5), one per booking; their events go to the outbox with each write. */
export interface RefundRepository {
  /** Joins the caller's transaction (the cancel's). */
  create(refund: Refund): Promise<void>;
  get(id: string): Promise<Refund | null>;
  ofBooking(bookingId: string): Promise<Refund | null>;
  /** The proof, only if the refund is still due; false otherwise (recorded meanwhile). */
  save(refund: Refund): Promise<boolean>;
}
export const REFUND_REPOSITORY = Symbol('RefundRepository');

/** Media for refund proofs (a `payment_proof` uploaded by the Owner or an Admin). */
export interface RefundProofs {
  /** False when the file isn't the uploader's own unused `payment_proof`. */
  attach(mediaId: string, by: string, refundId: string): Promise<boolean>;
  proofOf(mediaId: string, refundId: string): Promise<PaymentProof | null>;
}
export const REFUND_PROOFS = Symbol('RefundProofs');
export const BILLING_DEPOSITS = Symbol('BillingDeposits');

/** Where a business is paid (providers' payment methods): its main bank account and its QRIS image. */
export interface PaymentDetails {
  detailsOf(orgId: string): Promise<{
    bank: { bank: Bank; accountNumber: string; accountHolder: string } | null;
    qris: { url: string; urlExpiresAt: string | null } | null;
  }>;
}
export const PAYMENT_DETAILS = Symbol('PaymentDetails');

/** Media for payment proofs (`payment_proof`, uploaded by the customer). */
export interface PaymentProofs {
  /** False when the file isn't the customer's own unused `payment_proof`. */
  attach(mediaId: string, by: string, paymentId: string): Promise<boolean>;
  /** Links by media id, for proofs attached to these payments. */
  proofsOf(items: readonly { mediaId: string; paymentId: string }[]): Promise<Map<string, PaymentProof>>;
}
export const PAYMENT_PROOFS = Symbol('PaymentProofs');

/**
 * A stuck-payment reminder job (9.3): the customer's, of the round that started at `from` (the
 * invoice sent or the last rejection), or the provider's, of a waiting payment; or a refund's (12.5,
 * 1, 2 and 3 days after the cancel). `n`: 1st, 2nd, 3rd.
 */
export type PaymentTimerJob =
  | { kind: 'customer-reminder'; bookingId: string; invoiceId: string; from: string; n: number }
  | { kind: 'provider-reminder'; paymentId: string; n: number }
  | { kind: 'refund-reminder'; refundId: string; n: number };

/** Delayed jobs (BullMQ in the worker). Adding the same job again changes nothing; removing a missing one is fine. */
export interface PaymentTimerQueue {
  add(job: PaymentTimerJob, at: Date): Promise<void>;
  remove(job: PaymentTimerJob): Promise<void>;
}
export const PAYMENT_TIMER_QUEUE = Symbol('PaymentTimerQueue');

/** Events with no state change (a reminder is due): straight to the outbox. */
export interface BillingEvents {
  announce(events: readonly DomainEvent<string, unknown>[]): Promise<void>;
}
export const BILLING_EVENTS = Symbol('BillingEvents');

/** The admin fee entry of a completed booking (Rp 0 while waived), one per booking; joins the caller's transaction. */
export interface AdminFeeLedger {
  record(entry: { bookingId: string; invoiceId: string; orgId: string; amount: number; waived: boolean; completedAt: Date }): Promise<void>;
}
export const ADMIN_FEE_LEDGER = Symbol('AdminFeeLedger');
