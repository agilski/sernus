import type { Bank, BookingChange, BookingType, PaymentProof, ProviderMemberRole } from '@sernus/contracts';
import type { MemberContext } from '../../../../shared/application/access/provider-policy.js';
import type { Invoice } from '../../domain/invoice.js';
import type { Payment } from '../../domain/payment.js';

/** Invoices with their lines (the draft's, then the submitted ones); the submit puts InvoiceIssued in the outbox. */
export interface InvoiceRepository {
  /** The draft, joining the caller's transaction (the booking's Finish). */
  create(invoice: Invoice): Promise<void>;
  get(bookingId: string): Promise<Invoice | null>;
  /** The change (a draft edit or the submit), only if the invoice is still at `seenVersion` and a draft; false otherwise. */
  save(invoice: Invoice, seenVersion: number): Promise<boolean>;
  /** A submitted invoice's change (paid, or a reminder sent), only if still at `seenVersion`; false otherwise. Its events go to the outbox. */
  update(invoice: Invoice, seenVersion: number): Promise<boolean>;
}
export const INVOICE_REPOSITORY = Symbol('InvoiceRepository');

/** A job that is finishing, as booking hands it over to write its invoice. */
export interface FinishingJob {
  bookingId: string;
  orgId: string;
  customerId: string;
  type: BookingType;
  serviceTitle: string;
  quantity: number;
  unitPrice: number;
  adminFee: { amount: number; waived: boolean };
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
}
export const BILLING_JOBS = Symbol('BillingJobs');

/** Payments of invoices; their events go to the outbox with each write. */
export interface PaymentRepository {
  /** A new payment; false when the invoice already has an open one (a concurrent submit). */
  create(payment: Payment): Promise<boolean>;
  get(id: string): Promise<Payment | null>;
  /** An invoice's payments, newest first. */
  ofInvoice(invoiceId: string): Promise<Payment[]>;
  /** A decision, only if the payment is still pending; false otherwise. */
  save(payment: Payment): Promise<boolean>;
}
export const PAYMENT_REPOSITORY = Symbol('PaymentRepository');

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
