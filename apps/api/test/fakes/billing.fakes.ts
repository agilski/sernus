import type { BookingChange } from '@sernus/contracts';
import type {
  AdminFeeLedger,
  BillingDeposits,
  BillingEvents,
  BillingJobs,
  BillingWarranties,
  DepositFacts,
  FinishingJob,
  InvoiceRepository,
  PaymentDetails,
  PaymentProofs,
  PaymentRepository,
  PaymentTimerJob,
  PaymentTimerQueue,
  RefundProofs,
  RefundRepository,
  RefundToOpen,
} from '../../src/modules/billing/application/ports/billing.ports.js';
import type { CancelWithRefundRequest } from '@sernus/contracts';
import { Refund } from '../../src/modules/billing/domain/refund.js';
import { Invoice, type WarrantyTermsData } from '../../src/modules/billing/domain/invoice.js';
import { OPEN_PAYMENT, Payment } from '../../src/modules/billing/domain/payment.js';
import type { DomainEvent } from '../../src/shared/domain/domain-event.js';
import { ForbiddenError, NotFoundError, RuleViolationError } from '../../src/shared/domain/errors.js';
import type { MemberContext } from '../../src/shared/application/access/provider-policy.js';

/** Invoices by booking id, and the events written. */
export class InMemoryInvoices implements InvoiceRepository {
  rows = new Map<string, Invoice>();
  events: DomainEvent<string, unknown>[] = [];
  /** Bookings whose invoice was locked, in order. */
  locked: string[] = [];

  async lock(bookingId: string) {
    this.locked.push(bookingId);
  }
  async create(invoice: Invoice) {
    const s = invoice.snapshot();
    if (this.rows.has(s.bookingId)) throw new Error('duplicate invoice');
    this.rows.set(s.bookingId, Invoice.restore(s));
    this.record(invoice);
  }
  async get(bookingId: string) {
    const row = this.rows.get(bookingId);
    return row ? Invoice.restore(row.snapshot()) : null;
  }
  async save(invoice: Invoice, seenVersion: number) {
    const s = invoice.snapshot();
    const row = this.rows.get(s.bookingId)?.snapshot();
    if (!row || row.version !== seenVersion || row.status !== 'draft') return false;
    this.rows.set(s.bookingId, Invoice.restore(s));
    this.record(invoice);
    return true;
  }
  async update(invoice: Invoice, seenVersion: number) {
    const s = invoice.snapshot();
    const row = this.rows.get(s.bookingId)?.snapshot();
    if (!row || row.version !== seenVersion) return false;
    this.rows.set(s.bookingId, Invoice.restore(s));
    this.record(invoice);
    return true;
  }
  async reopen(invoice: Invoice, seenVersion: number) {
    const s = invoice.snapshot();
    const row = this.rows.get(s.bookingId)?.snapshot();
    if (!row || row.version !== seenVersion || row.status !== 'issued' || row.reopenedAt) return false;
    this.rows.set(s.bookingId, Invoice.restore(s));
    this.record(invoice);
    return true;
  }
  private record(invoice: Invoice) {
    this.events.push(...invoice.pullEvents());
  }
}

/** Booking's side: `job` is the job that finishes (or an error to throw); `operators` maps booking → user on it. */
export class FakeBillingJobs implements BillingJobs {
  job: Omit<FinishingJob, 'by' | 'role' | 'now'> | Error | null = null;
  now = new Date('2026-12-22T03:00:00Z');
  version = 0;
  onJob = new Map<string, string>();
  finished: string[] = [];

  async finish(member: MemberContext, bookingId: string, version: number, issue: (job: FinishingJob) => Promise<void>): Promise<BookingChange> {
    if (this.job instanceof Error) throw this.job;
    if (!this.job || this.job.bookingId !== bookingId) throw new Error('no such job');
    await issue({ ...this.job, by: member.userId, role: member.role, now: this.now });
    this.finished.push(bookingId);
    return { id: bookingId, status: 'finished', version: version + 1, operatorMemberId: null };
  }
  async onTheJob(member: MemberContext, bookingId: string) {
    return this.onJob.get(bookingId) === member.userId;
  }
  /** Mirrors booking's rule: a proof by the Owner or an Admin, cash by the member on the job, from Finished only. */
  completed: string[] = [];
  async complete(member: MemberContext, bookingId: string, via: 'proof' | 'cash', record: () => Promise<void>): Promise<BookingChange> {
    if (this.completed.includes(bookingId)) throw new RuleViolationError('INVALID_TRANSITION', 'Already completed', { status: 'completed' });
    const ok = via === 'proof' ? member.role === 'owner' || member.role === 'admin' : this.onJob.get(bookingId) === member.userId;
    if (!ok) throw new ForbiddenError('Not allowed to complete');
    await record();
    this.completed.push(bookingId);
    return { id: bookingId, status: 'completed', version: this.version + 1, operatorMemberId: null };
  }
  async completeBySernus(bookingId: string, record: () => Promise<void>): Promise<BookingChange> {
    if (this.completed.includes(bookingId)) throw new RuleViolationError('INVALID_TRANSITION', 'Already completed', { status: 'completed' });
    await record();
    this.completed.push(bookingId);
    return { id: bookingId, status: 'completed', version: this.version + 1, operatorMemberId: null };
  }
}

/** The catalog's warranties by `orgId|listingId`. */
export class FakeBillingWarranties implements BillingWarranties {
  readonly terms = new Map<string, WarrantyTermsData[]>();
  async forService(orgId: string, listingId: string) {
    return this.terms.get(`${orgId}|${listingId}`) ?? [];
  }
}

/** Payments by id, with the one-open-payment rule of the database's unique index. */
export class InMemoryPayments implements PaymentRepository {
  rows = new Map<string, Payment>();
  events: DomainEvent<string, unknown>[] = [];
  private order: string[] = [];

  async create(payment: Payment) {
    const s = payment.snapshot();
    const open = [...this.rows.values()].some((p) => {
      const o = p.snapshot();
      return s.purpose === 'deposit' ? o.purpose === 'deposit' && o.bookingId === s.bookingId && o.status === 'pending' : o.invoiceId === s.invoiceId && OPEN_PAYMENT.has(o.status);
    });
    if (open) return false;
    this.rows.set(s.id, Payment.restore(s));
    this.order.unshift(s.id);
    this.events.push(...payment.pullEvents());
    return true;
  }
  async get(id: string) {
    const row = this.rows.get(id);
    return row ? Payment.restore(row.snapshot()) : null;
  }
  async ofInvoice(invoiceId: string) {
    return this.order.map((id) => Payment.restore(this.rows.get(id)!.snapshot())).filter((p) => p.snapshot().invoiceId === invoiceId);
  }
  async ofDeposit(bookingId: string) {
    return this.order.map((id) => Payment.restore(this.rows.get(id)!.snapshot())).filter((p) => p.snapshot().purpose === 'deposit' && p.snapshot().bookingId === bookingId);
  }
  async save(payment: Payment) {
    const s = payment.snapshot();
    const status = this.rows.get(s.id)?.snapshot().status;
    if (status !== 'pending' && status !== 'not_received') return false;
    this.rows.set(s.id, Payment.restore(s));
    this.events.push(...payment.pullEvents());
    return true;
  }
}

/** Where each business is paid. */
export class FakePaymentDetails implements PaymentDetails {
  details = new Map<string, Awaited<ReturnType<PaymentDetails['detailsOf']>>>();
  async detailsOf(orgId: string) {
    return this.details.get(orgId) ?? { bank: null, qris: null };
  }
}

/** Proof uploads: media id → who uploaded it; attached ones map to their payment. */
export class FakePaymentProofs implements PaymentProofs {
  uploads = new Map<string, string>();
  attached = new Map<string, string>();
  async attach(mediaId: string, by: string, paymentId: string) {
    if (this.uploads.get(mediaId) !== by || this.attached.has(mediaId)) return false;
    this.attached.set(mediaId, paymentId);
    return true;
  }
  async proofsOf(items: readonly { mediaId: string; paymentId: string }[]) {
    return new Map(
      items
        .filter((i) => this.attached.get(i.mediaId) === i.paymentId)
        .map((i) => [i.mediaId, { id: i.mediaId, status: 'ready' as const, url: `https://media.test/${i.mediaId}`, thumbnailUrl: null, urlExpiresAt: null }]),
    );
  }
}

/** Timer jobs by their identity (adding twice keeps one). */
export class FakePaymentTimers implements PaymentTimerQueue {
  jobs = new Map<string, { job: PaymentTimerJob; at: Date }>();
  static key = (job: PaymentTimerJob) =>
    job.kind === 'customer-reminder' ? `c_${job.invoiceId}_${job.from}_${job.n}` : job.kind === 'provider-reminder' ? `p_${job.paymentId}_${job.n}` : `r_${job.refundId}_${job.n}`;
  async add(job: PaymentTimerJob, at: Date) {
    this.jobs.set(FakePaymentTimers.key(job), { job, at });
  }
  async remove(job: PaymentTimerJob) {
    this.jobs.delete(FakePaymentTimers.key(job));
  }
  list() {
    return [...this.jobs.values()];
  }
}

export class FakeBillingEvents implements BillingEvents {
  events: DomainEvent<string, unknown>[] = [];
  async announce(events: readonly DomainEvent<string, unknown>[]) {
    this.events.push(...events);
  }
}

/** Admin fee entries, one per booking. */
export class InMemoryAdminFees implements AdminFeeLedger {
  entries: Parameters<AdminFeeLedger['record']>[0][] = [];
  async record(entry: Parameters<AdminFeeLedger['record']>[0]) {
    if (this.entries.some((e) => e.bookingId === entry.bookingId)) throw new Error('duplicate fee entry');
    this.entries.push(entry);
  }
}

/**
 * Booking's deposit side, mirroring its rules: a proof only while due and before the deadline, one at
 * a time; confirm (managers) moves to booked; a rejection is due again unless `rejectOutcome` says cancelled.
 */
export class FakeBillingDeposits implements BillingDeposits {
  rows = new Map<string, DepositFacts>();
  rejectOutcome: 'due' | 'cancelled' = 'due';
  now = () => new Date();

  async of(bookingId: string) {
    const d = this.rows.get(bookingId);
    return d ? { ...d } : null;
  }
  async proofSubmitted(customerId: string, bookingId: string, record: () => Promise<void>) {
    const d = this.rows.get(bookingId);
    if (!d || d.customerId !== customerId) throw new NotFoundError('No such booking');
    if (d.status !== 'deposit_due') throw new RuleViolationError('INVALID_TRANSITION', 'Not due', { status: d.status });
    if (d.proofWaiting) throw new RuleViolationError('DEPOSIT_PROOF_WAITING', 'A proof waits');
    if (!d.dueBy || this.now() >= d.dueBy) throw new RuleViolationError('DEPOSIT_OVERDUE', 'Too late');
    await record();
    this.rows.set(bookingId, { ...d, proofWaiting: true, dueBy: null });
  }
  async confirmed(member: MemberContext, bookingId: string, record: () => Promise<void>): Promise<BookingChange> {
    const d = this.rows.get(bookingId);
    if (!d || d.orgId !== member.orgId) throw new NotFoundError('No such booking');
    if (member.role === 'operator') throw new ForbiddenError('Only the Owner or an Admin');
    if (!d.proofWaiting) throw new RuleViolationError('INVALID_TRANSITION', 'No proof', { status: d.status });
    await record();
    this.rows.set(bookingId, { ...d, status: 'booked', proofWaiting: false, paidAt: this.now() });
    return { id: bookingId, status: 'booked', version: 3, operatorMemberId: null };
  }
  async rejected(member: MemberContext, bookingId: string, record: () => Promise<void>) {
    const d = this.rows.get(bookingId);
    if (!d || d.orgId !== member.orgId) throw new NotFoundError('No such booking');
    await record();
    const due = this.rejectOutcome === 'due';
    this.rows.set(bookingId, { ...d, status: due ? 'deposit_due' : 'cancelled', proofWaiting: false, dueBy: due ? new Date(this.now().getTime() + 6 * 3_600_000) : null });
    return this.rejectOutcome;
  }
  /** Booked with the deposit paid, by the Owner or an Admin; the refund amount as booking works it out. */
  async cancelWithRefund(member: MemberContext, bookingId: string, body: CancelWithRefundRequest, open: (refund: RefundToOpen) => Promise<void>): Promise<BookingChange> {
    const d = this.rows.get(bookingId);
    if (!d || d.orgId !== member.orgId) throw new NotFoundError('No such booking');
    if (member.role === 'operator') throw new ForbiddenError('Only the Owner or an Admin');
    if (!d.paidAt || d.status !== 'booked') throw new RuleViolationError('DEPOSIT_NOT_PAID', 'Not paid', { status: d.status });
    const amount = body.askedBy === 'provider' || body.refund.kind === 'full' ? d.amount : body.refund.kind === 'none' ? 0 : body.refund.amount;
    await open({ bookingId, orgId: d.orgId, customerId: d.customerId, deposit: d.amount, amount, askedBy: body.askedBy, reason: body.reason, by: member.userId, now: this.now() });
    this.rows.set(bookingId, { ...d, status: 'cancelled' });
    return { id: bookingId, status: 'cancelled', version: body.version + 1, operatorMemberId: null };
  }
}

/** Refunds by id, one per booking, and the events written. */
export class InMemoryRefunds implements RefundRepository {
  rows = new Map<string, Refund>();
  events: DomainEvent<string, unknown>[] = [];
  async create(refund: Refund) {
    const s = refund.snapshot();
    if ([...this.rows.values()].some((r) => r.snapshot().bookingId === s.bookingId)) throw new Error('duplicate refund');
    this.rows.set(s.id, Refund.restore(s));
    this.events.push(...refund.pullEvents());
  }
  async get(id: string) {
    const row = this.rows.get(id);
    return row ? Refund.restore(row.snapshot()) : null;
  }
  async ofBooking(bookingId: string) {
    const row = [...this.rows.values()].find((r) => r.snapshot().bookingId === bookingId);
    return row ? Refund.restore(row.snapshot()) : null;
  }
  async save(refund: Refund) {
    const s = refund.snapshot();
    if (this.rows.get(s.id)?.snapshot().status !== 'due') return false;
    this.rows.set(s.id, Refund.restore(s));
    this.events.push(...refund.pullEvents());
    return true;
  }
}

/** Refund proof uploads: media id → who uploaded it; attached ones map to their refund. */
export class FakeRefundProofs implements RefundProofs {
  uploads = new Map<string, string>();
  attached = new Map<string, string>();
  async attach(mediaId: string, by: string, refundId: string) {
    if (this.uploads.get(mediaId) !== by || this.attached.has(mediaId)) return false;
    this.attached.set(mediaId, refundId);
    return true;
  }
  async proofOf(mediaId: string, refundId: string) {
    return this.attached.get(mediaId) === refundId ? { id: mediaId, status: 'ready' as const, url: `https://media.test/${mediaId}`, thumbnailUrl: null, urlExpiresAt: null } : null;
  }
}
