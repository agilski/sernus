import type { PaymentProof, StatementStatus } from '@sernus/contracts';
import type {
  AdminFeeEntries,
  BookingsPause,
  SernusPaidRefund,
  SernusRefundSource,
  StatementBookings,
  StatementBusinesses,
  StatementLineRecord,
  StatementProofs,
  StatementReferences,
  StatementRepository,
} from '../../src/modules/billing/application/ports/statements.ports.js';
import { Statement } from '../../src/modules/billing/domain/statement.js';
import type { AdminAuditRecord } from '../../src/shared/application/admin-audit.port.js';
import type { DomainEvent } from '../../src/shared/domain/domain-event.js';

/** Statements by id, their lines, the events written and the admin log. */
export class InMemoryStatements implements StatementRepository {
  rows = new Map<string, Statement>();
  lines = new Map<string, StatementLineRecord[]>();
  events: DomainEvent<string, unknown>[] = [];
  audit: AdminAuditRecord[] = [];

  async exists(orgId: string, month: string) {
    return this.all().some((s) => s.snapshot().orgId === orgId && s.snapshot().month === month);
  }
  async create(statement: Statement, lines: readonly StatementLineRecord[]) {
    const s = statement.snapshot();
    if (await this.exists(s.orgId, s.month)) return false;
    this.rows.set(s.id, Statement.restore(s));
    this.lines.set(s.id, [...lines]);
    this.events.push(...statement.pullEvents());
    return true;
  }
  async get(id: string) {
    const row = this.rows.get(id);
    return row ? Statement.restore(row.snapshot()) : null;
  }
  async save(statement: Statement, seenVersion: number, audit: readonly AdminAuditRecord[] = []) {
    const s = statement.snapshot();
    const row = this.rows.get(s.id)?.snapshot();
    if (!row || row.version !== seenVersion) return false;
    this.rows.set(s.id, Statement.restore({ ...s, version: seenVersion + 1 }));
    this.events.push(...statement.pullEvents());
    this.audit.push(...audit);
    return true;
  }
  async linesOf(statementId: string) {
    return this.lines.get(statementId) ?? [];
  }
  async ofOrg(orgId: string, limit: number) {
    return this.sorted(this.all().filter((s) => s.snapshot().orgId === orgId)).slice(0, limit);
  }
  /** `lock:<org>` and `pauses:<org>`, in the order they ran. */
  calls: string[] = [];
  async lockOrg(orgId: string) {
    this.calls.push(`lock:${orgId}`);
  }
  async pausesBookings(orgId: string) {
    this.calls.push(`pauses:${orgId}`);
    return this.all().some((s) => s.snapshot().orgId === orgId && s.pausesBookings);
  }
  async open() {
    return this.all().filter((s) => ['due', 'overdue'].includes(s.snapshot().status) || (s.snapshot().status === 'proof_sent' && s.snapshot().proofRejections > 0));
  }
  async list(filter: { status?: StatementStatus; month?: string }, limit: number) {
    return this.sorted(this.all().filter((s) => (!filter.status || s.snapshot().status === filter.status) && (!filter.month || s.snapshot().month === filter.month))).slice(0, limit);
  }
  private all() {
    return [...this.rows.values()].map((s) => Statement.restore(s.snapshot()));
  }
  private sorted(list: Statement[]) {
    return list.sort((a, b) => b.snapshot().month.localeCompare(a.snapshot().month) || a.snapshot().reference.localeCompare(b.snapshot().reference));
  }
}

export class FakeStatementReferences implements StatementReferences {
  counters = new Map<string, number>();
  async next(month: string) {
    const n = (this.counters.get(month) ?? 0) + 1;
    this.counters.set(month, n);
    return n;
  }
}

export class FakeAdminFeeEntries implements AdminFeeEntries {
  entries: { bookingId: string; orgId: string; amount: number; waived: boolean; completedAt: Date }[] = [];
  async completedIn(from: Date, to: Date) {
    return this.entries.filter((e) => e.completedAt >= from && e.completedAt < to);
  }
}

export class FakeSernusRefundSource implements SernusRefundSource {
  refunds: SernusPaidRefund[] = [];
  async paidIn(from: Date, to: Date) {
    return this.refunds.filter((r) => r.paidAt >= from && r.paidAt < to);
  }
}

export class FakeStatementBookings implements StatementBookings {
  async cardsOf(bookingIds: readonly string[]) {
    return new Map(bookingIds.map((id) => [id, { referenceNo: `SRN-2701-${id.slice(-4)}`, serviceTitle: `Service ${id.slice(-4)}` }]));
  }
}

/** The business's `bookings_paused` as billing last set it. */
export class FakeBookingsPause implements BookingsPause {
  paused = new Map<string, boolean>();
  async set(orgId: string, paused: boolean) {
    this.paused.set(orgId, paused);
  }
}

/** Attaches any file not in `bad`; links each proof as ready. */
export class FakeStatementProofs implements StatementProofs {
  bad = new Set<string>();
  attached = new Map<string, string>();
  async attach(mediaId: string, _by: string, statementId: string) {
    if (this.bad.has(mediaId)) return false;
    this.attached.set(mediaId, statementId);
    return true;
  }
  async proofOf(mediaId: string): Promise<PaymentProof | null> {
    return { id: mediaId, status: 'ready', url: `https://files.test/${mediaId}`, thumbnailUrl: null, urlExpiresAt: null };
  }
}

export class FakeStatementBusinesses implements StatementBusinesses {
  names = new Map<string, string | null>();
  async namesOf(orgIds: readonly string[]) {
    return new Map(orgIds.map((id) => [id, this.names.get(id) ?? null]));
  }
}
