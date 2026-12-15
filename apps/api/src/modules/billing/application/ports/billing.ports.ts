import type { BookingChange, ProviderMemberRole } from '@sernus/contracts';
import type { MemberContext } from '../../../../shared/application/access/provider-policy.js';
import type { Invoice } from '../../domain/invoice.js';

/** Invoices with their lines (the draft's, then the submitted ones); the submit puts InvoiceIssued in the outbox. */
export interface InvoiceRepository {
  /** The draft, joining the caller's transaction (the booking's Finish). */
  create(invoice: Invoice): Promise<void>;
  get(bookingId: string): Promise<Invoice | null>;
  /** The change (a draft edit or the submit), only if the invoice is still at `seenVersion` and a draft; false otherwise. */
  save(invoice: Invoice, seenVersion: number): Promise<boolean>;
}
export const INVOICE_REPOSITORY = Symbol('InvoiceRepository');

/** A job that is finishing, as booking hands it over to write its invoice. */
export interface FinishingJob {
  bookingId: string;
  orgId: string;
  customerId: string;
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
}
export const BILLING_JOBS = Symbol('BillingJobs');
