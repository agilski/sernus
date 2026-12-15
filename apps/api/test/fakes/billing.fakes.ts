import type { BookingChange } from '@sernus/contracts';
import type { BillingJobs, FinishingJob, InvoiceRepository, StoredRevision } from '../../src/modules/billing/application/ports/billing.ports.js';
import { Invoice, type InvoiceIssued } from '../../src/modules/billing/domain/invoice.js';
import type { MemberContext } from '../../src/shared/application/access/provider-policy.js';

/** Invoices by booking id, every sent revision kept, and the events written. */
export class InMemoryInvoices implements InvoiceRepository {
  rows = new Map<string, Invoice>();
  history = new Map<string, StoredRevision[]>();
  events: InvoiceIssued[] = [];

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
    if (!row || row.version !== seenVersion || row.status === 'paid') return false;
    this.rows.set(s.bookingId, Invoice.restore(s));
    this.record(invoice);
    return true;
  }
  async revisions(invoiceId: string) {
    return [...(this.history.get(invoiceId) ?? [])].reverse();
  }

  private record(invoice: Invoice) {
    const s = invoice.snapshot();
    const { subtotal, total } = invoice.totals();
    const events = invoice.pullEvents() as InvoiceIssued[];
    if (s.status !== 'draft' && events.length > 0) {
      this.history.set(s.id, [...(this.history.get(s.id) ?? []), { revision: s.revision, lines: s.lines, subtotal, total, issuedBy: s.updatedBy, issuedAt: s.updatedAt }]);
    }
    this.events.push(...events);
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
}
