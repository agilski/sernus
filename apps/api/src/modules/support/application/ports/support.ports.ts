import type { AdminReportFilter, BookingStatus, BookingType, PaymentProof, ReportThread } from '@sernus/contracts';
import type { AdminAuditRecord } from '../../../../shared/application/admin-audit.port.js';
import type { Report } from '../../domain/report.js';
import type { RefundRequest } from '../../domain/refund-request.js';

/** A message on a report's thread with Sernus. */
export interface ReportMessageRecord {
  id: string;
  reportId: string;
  thread: ReportThread;
  author: 'sernus' | 'reporter' | 'counterpart';
  authorId: string;
  text: string;
  createdAt: Date;
}

/** What else commits with a report change: a message, the admin log. */
export interface ReportWrite {
  message?: ReportMessageRecord;
  audit?: readonly AdminAuditRecord[];
}

/**
 * Reports, their messages (support schema). Writes join the caller's unit of work and put the
 * report's events in the outbox.
 */
export interface ReportRepository {
  /** False when the reporter already has an open report on this subject (the open key is taken), or the payment has one. */
  create(report: Report, write?: ReportWrite): Promise<boolean>;
  get(id: string): Promise<Report | null>;
  /** Only if still at `seenVersion`; false otherwise. */
  save(report: Report, seenVersion: number, write?: ReportWrite): Promise<boolean>;
  /** The reporter's open report on this subject (its open key). */
  openByKey(openKey: string): Promise<Report | null>;
  /** How many of this person's Help reports (no subject) are open. */
  openHelpCount(reporterId: string): Promise<number>;
  /** Reports this person sent, newest first. */
  sentBy(reporterId: string, limit: number): Promise<Report[]>;
  /** Reports the counterpart was asked about: a customer's (provider reports), or a business's (customer reports). */
  askedOf(counterpart: { customerId: string } | { orgId: string }, limit: number): Promise<Report[]>;
  /** Reports a business's staff sent, newest first (the Owner and Admins see their team's). */
  sentByBusiness(orgId: string, limit: number): Promise<Report[]>;
  /** Sernus's list: open oldest first, resolved newest first; `missedIds` narrows to these reports. */
  list(filter: AdminReportFilter, limit: number, onlyIds?: readonly string[]): Promise<Report[]>;
  messages(reportId: string, thread?: ReportThread): Promise<ReportMessageRecord[]>;
}
export const REPORT_REPOSITORY = Symbol('ReportRepository');

export interface RefundRequestRepository {
  create(request: RefundRequest): Promise<void>;
  get(id: string): Promise<RefundRequest | null>;
  ofReport(reportId: string): Promise<RefundRequest | null>;
  ofReports(reportIds: readonly string[]): Promise<Map<string, RefundRequest>>;
  /** Reports whose request is missed (Sernus's list). */
  missedReportIds(): Promise<string[]>;
  /** Only if still in `expected` status; false otherwise. Its events go to the outbox. */
  save(request: RefundRequest, expected: string): Promise<boolean>;
}
export const REFUND_REQUEST_REPOSITORY = Symbol('RefundRequestRepository');

/** The month's next report number, inside the unit of work. */
export interface ReportReferences {
  next(month: string): Promise<number>;
}
export const REPORT_REFERENCES = Symbol('ReportReferences');

/** Booking's ReportableBookings. */
export interface SupportBookings {
  get(bookingId: string): Promise<{ id: string; orgId: string; customerId: string; referenceNo: string; type: BookingType; status: BookingStatus; endedAt: Date | null } | null>;
  referencesOf(bookingIds: readonly string[]): Promise<Map<string, string>>;
  isOnTheJob(member: { userId: string; orgId: string; role: 'owner' | 'admin' | 'operator' }, bookingId: string): Promise<boolean>;
}
export const SUPPORT_BOOKINGS = Symbol('SupportBookings');

/** Messaging's ReportableChats. */
export interface SupportChats {
  thread(threadId: string): Promise<{ id: string; customerId: string; orgId: string } | null>;
  threadOf(customerId: string, orgId: string): Promise<string | null>;
  transcript(threadId: string): Promise<{ id: string; senderRole: 'customer' | 'owner' | 'admin' | 'operator' | null; senderId: string | null; body: string | null; hasPhoto: boolean; sentAt: Date }[]>;
}
export const SUPPORT_CHATS = Symbol('SupportChats');

/** Providers' directory and team. */
export interface SupportProviders {
  exists(orgId: string): Promise<boolean>;
  namesOf(orgIds: readonly string[]): Promise<Map<string, string | null>>;
  timeZoneOf(orgId: string): Promise<string>;
  /** Staff names by user id (for the chat transcript). */
  staffNames(userIds: readonly string[]): Promise<Map<string, string | null>>;
}
export const SUPPORT_PROVIDERS = Symbol('SupportProviders');

/** Billing's BillingSupport (each joins the caller's unit of work). */
export interface SupportBilling {
  facts(bookingId: string): Promise<{
    invoiceStatus: 'draft' | 'issued' | 'paid';
    amountDue: number;
    payments: { id: string; method: 'bank_transfer' | 'qris' | 'cash'; status: 'pending' | 'confirmed' | 'rejected' | 'not_received' | 'voided'; amount: number; submittedAt: Date; decidedAt: Date | null }[];
    canReopenInvoice: boolean;
    customerDidntPayOpensAt: Date | null;
    paymentProblemOpensAt: Date | null;
  } | null>;
  /** `paymentId`: the open payment Sernus looked at (null: none); another one open now is a ConflictError. */
  askToPay(bookingId: string, adminId: string, paymentId: string | null): Promise<void>;
  markReceived(bookingId: string, adminId: string, paymentId: string | null): Promise<void>;
  reopenInvoice(bookingId: string): Promise<void>;
}
export const SUPPORT_BILLING = Symbol('SupportBilling');

/** Media subjects of a report's files. */
export type ReportFileSubject = 'report' | 'report_message' | 'report_refund';

/** Media's attach and links for report files (`report_file`) and refund proofs (`payment_proof`). */
export interface ReportFiles {
  /** False when a file can't be used (not the sender's, not ready, already used). */
  attach(mediaIds: readonly string[], by: string, subject: { type: ReportFileSubject; id: string }): Promise<boolean>;
  filesOf(type: ReportFileSubject, subjectIds: readonly string[]): Promise<Map<string, PaymentProof[]>>;
}
export const REPORT_FILES = Symbol('ReportFiles');

export type SupportTimerJob = { kind: 'refund-request-reminder'; refundRequestId: string; n: number } | { kind: 'refund-request-due'; refundRequestId: string };

export interface SupportTimerQueue {
  add(job: SupportTimerJob, at: Date): Promise<void>;
  remove(job: SupportTimerJob): Promise<void>;
}
export const SUPPORT_TIMER_QUEUE = Symbol('SupportTimerQueue');
