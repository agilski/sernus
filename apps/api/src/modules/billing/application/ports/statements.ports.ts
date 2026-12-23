import type { PaymentProof, SernusPayTo, StatementLine, StatementStatus } from '@sernus/contracts';
import type { AdminAuditRecord } from '../../../../shared/application/admin-audit.port.js';
import type { Statement } from '../../domain/statement.js';

/** A line as stored with the statement (snapshotted when it is issued). */
export type StatementLineRecord = Omit<StatementLine, 'at'> & { at: Date };

export interface StatementRepository {
  exists(orgId: string, month: string): Promise<boolean>;
  /** The statement, its lines and its StatementIssued, joining the caller's transaction; false if the business already has one for the month. */
  create(statement: Statement, lines: readonly StatementLineRecord[]): Promise<boolean>;
  get(id: string): Promise<Statement | null>;
  /** Only if still at `seenVersion` (bumped by one); its events go to the outbox, the audit entries to the admin log. */
  save(statement: Statement, seenVersion: number, audit?: readonly AdminAuditRecord[]): Promise<boolean>;
  linesOf(statementId: string): Promise<StatementLineRecord[]>;
  /** A business's statements, newest month first. */
  ofOrg(orgId: string, limit: number): Promise<Statement[]>;
  /** Holds the business's statement lock until the caller's transaction ends (taken before `pausesBookings`). */
  lockOrg(orgId: string): Promise<void>;
  /** Whether any of the business's statements keeps its bookings paused (overdue past the pause date), as the caller's transaction sees it. */
  pausesBookings(orgId: string): Promise<boolean>;
  /** Due, overdue, or a proof sent after a rejection: the ones the timers may move (reminders, overdue, pause). */
  open(): Promise<Statement[]>;
  /** S01: newest month first, then reference. */
  list(filter: { status?: StatementStatus; month?: string }, limit: number): Promise<Statement[]>;
}
export const STATEMENT_REPOSITORY = Symbol('StatementRepository');

/** `ADM-YYMM-NNNN` numbers: one counter per month, taken in the statement's transaction (no gaps). */
export interface StatementReferences {
  next(month: string): Promise<number>;
}
export const STATEMENT_REFERENCES = Symbol('StatementReferences');

/** Admin fee entries written when bookings completed (billing.admin_fee_entries). */
export interface AdminFeeEntries {
  completedIn(from: Date, to: Date): Promise<{ bookingId: string; orgId: string; amount: number; waived: boolean; completedAt: Date }[]>;
}
export const ADMIN_FEE_ENTRIES = Symbol('AdminFeeEntries');

/** A refund Sernus paid to a customer for a business, after it missed the date (Support, 13.1). */
export interface SernusPaidRefund {
  refundRequestId: string;
  reportId: string;
  reportReference: string;
  orgId: string;
  bookingId: string | null;
  amount: number;
  paidAt: Date;
}

/** Support fills this at start-up (Support imports billing, never the other way). */
export interface SernusRefundSource {
  /** Requests Sernus paid with `paid_at` in [from, to). */
  paidIn(from: Date, to: Date): Promise<SernusPaidRefund[]>;
}

/** The booked service's reference and title for a fee line. */
export interface StatementBookings {
  cardsOf(bookingIds: readonly string[]): Promise<Map<string, { referenceNo: string; serviceTitle: string }>>;
}
export const STATEMENT_BOOKINGS = Symbol('StatementBookings');

/** Providers' `bookings_paused`: set in the caller's transaction. */
export interface BookingsPause {
  set(orgId: string, paused: boolean): Promise<void>;
}
export const BOOKINGS_PAUSE = Symbol('BookingsPause');

export interface StatementProofs {
  /** Attaches the uploader's own ready `payment_proof` to the statement; false when it can't be used. */
  attach(mediaId: string, by: string, statementId: string): Promise<boolean>;
  proofOf(mediaId: string, statementId: string): Promise<PaymentProof | null>;
}
export const STATEMENT_PROOFS = Symbol('StatementProofs');

/** Business names for S01. */
export interface StatementBusinesses {
  namesOf(orgIds: readonly string[]): Promise<Map<string, string | null>>;
}
export const STATEMENT_BUSINESSES = Symbol('StatementBusinesses');

/** Sernus's bank account from the server settings; null until all three are set. */
export const SERNUS_PAY_TO = Symbol('SernusPayTo');
export type SernusPayToValue = SernusPayTo | null;
