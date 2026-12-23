import { Inject, Injectable } from '@nestjs/common';
import type {
  AdminRejectStatementProof,
  AdminStatementFilter,
  AdminStatementSummary,
  AdminStatementVersion,
  AdminStatementView,
  ProviderStatements,
  StatementSummary,
  StatementView,
  SubmitStatementProofRequest,
} from '@sernus/contracts';
import { assertCan, policyFor, subjectOf, type MemberContext } from '../../../shared/application/access/provider-policy.js';
import type { AdminAuditRecord } from '../../../shared/application/admin-audit.port.js';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { UNIT_OF_WORK, type UnitOfWork } from '../../../shared/application/unit-of-work.js';
import { ConflictError, NotFoundError, RuleViolationError } from '../../../shared/domain/errors.js';
import { newId } from '../../../shared/domain/id.js';
import { monthRange, previousMonth, statementMonthOf, statementOverdueAt, statementReference, statementReminderTimes } from '../domain/statement-calendar.js';
import { Statement } from '../domain/statement.js';
import {
  ADMIN_FEE_ENTRIES,
  BOOKINGS_PAUSE,
  SERNUS_PAY_TO,
  STATEMENT_BOOKINGS,
  STATEMENT_BUSINESSES,
  STATEMENT_PROOFS,
  STATEMENT_REFERENCES,
  STATEMENT_REPOSITORY,
  type AdminFeeEntries,
  type BookingsPause,
  type SernusPaidRefund,
  type SernusPayToValue,
  type SernusRefundSource,
  type StatementBookings,
  type StatementBusinesses,
  type StatementLineRecord,
  type StatementProofs,
  type StatementReferences,
  type StatementRepository,
} from './ports/statements.ports.js';

const PROVIDER_LIST_MAX = 36;
const ADMIN_LIST_MAX = 200;
const OPEN = new Set(['due', 'proof_sent', 'overdue']);

/**
 * Sernus-paid refunds by month (13.1's requests that went back to Sernus). Support registers its
 * source at start-up; until then (or in a worker without it) there are none.
 */
@Injectable()
export class SernusRefunds implements SernusRefundSource {
  #source: SernusRefundSource | null = null;

  register(source: SernusRefundSource): void {
    if (this.#source) throw new Error('A Sernus refund source is already registered');
    this.#source = source;
  }

  paidIn(from: Date, to: Date): Promise<SernusPaidRefund[]> {
    return this.#source ? this.#source.paidIn(from, to) : Promise.resolve([]);
  }
}

/** A business already had last month's statement (a run at the same time): roll back, keeping the number. */
class AlreadyIssued extends Error {}

type Activity = { fees: Awaited<ReturnType<AdminFeeEntries['completedIn']>>; refunds: SernusPaidRefund[] };

/**
 * The 1st (WIB): last month's statement for each business with a completed booking or a Sernus-paid
 * refund in it. Runs often and issues only what is missing, so a missed run catches up.
 */
@Injectable()
export class IssueStatementsUseCase {
  constructor(
    @Inject(STATEMENT_REPOSITORY) private readonly statements: StatementRepository,
    @Inject(STATEMENT_REFERENCES) private readonly references: StatementReferences,
    @Inject(ADMIN_FEE_ENTRIES) private readonly entries: AdminFeeEntries,
    private readonly refunds: SernusRefunds,
    @Inject(STATEMENT_BOOKINGS) private readonly bookings: StatementBookings,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
  ) {}

  /** How many statements it issued. */
  async issue(now: Date): Promise<number> {
    const month = previousMonth(statementMonthOf(now));
    let issued = 0;
    for (const [orgId, activity] of await this.activity(month)) {
      if (await this.statements.exists(orgId, month)) continue;
      const lines = await this.linesOf(activity);
      try {
        await this.uow.run(async () => {
          const statement = Statement.issue({
            id: newId(),
            orgId,
            month,
            reference: statementReference(month, await this.references.next(month)),
            feesTotal: sum(activity.fees),
            bookingCount: activity.fees.length,
            sernusRefundsTotal: sum(activity.refunds),
            now,
          });
          if (!(await this.statements.create(statement, lines))) throw new AlreadyIssued();
        });
        issued += 1;
      } catch (error) {
        if (!(error instanceof AlreadyIssued)) throw error;
      }
    }
    return issued;
  }

  /** Businesses with activity last month and no statement for it yet (the Statement job missed alert). */
  async missing(now: Date): Promise<number> {
    const month = previousMonth(statementMonthOf(now));
    let missing = 0;
    for (const orgId of (await this.activity(month)).keys()) if (!(await this.statements.exists(orgId, month))) missing += 1;
    return missing;
  }

  private async activity(month: string): Promise<Map<string, Activity>> {
    const { from, to } = monthRange(month);
    const [fees, refunds] = await Promise.all([this.entries.completedIn(from, to), this.refunds.paidIn(from, to)]);
    const byOrg = new Map<string, Activity>();
    const of = (orgId: string) => byOrg.get(orgId) ?? byOrg.set(orgId, { fees: [], refunds: [] }).get(orgId)!;
    for (const f of fees) of(f.orgId).fees.push(f);
    for (const r of refunds) of(r.orgId).refunds.push(r);
    return byOrg;
  }

  private async linesOf({ fees, refunds }: Activity): Promise<StatementLineRecord[]> {
    const cards = await this.bookings.cardsOf(fees.map((f) => f.bookingId));
    return [
      ...[...fees]
        .sort((a, b) => a.completedAt.getTime() - b.completedAt.getTime())
        .map((f): StatementLineRecord => {
          const card = cards.get(f.bookingId);
          return { kind: 'admin_fee', bookingId: f.bookingId, reportId: null, reference: card?.referenceNo ?? '', title: card?.serviceTitle ?? null, amount: f.amount, waived: f.waived, at: f.completedAt };
        }),
      ...[...refunds]
        .sort((a, b) => a.paidAt.getTime() - b.paidAt.getTime())
        .map((r): StatementLineRecord => ({ kind: 'sernus_refund', bookingId: r.bookingId, reportId: r.reportId, reference: r.reportReference, title: null, amount: r.amount, waived: false, at: r.paidAt })),
    ];
  }
}

const sum = (list: readonly { amount: number }[]) => list.reduce((total, x) => total + x.amount, 0);

/**
 * Reminders (09:00 WIB the 12th and the 15th, while due), overdue from the 16th, bookings paused from
 * the 22nd. Each run moves what is due by then, so a late or missed run catches up (only the latest
 * reminder, none once overdue).
 */
@Injectable()
export class StatementTimersUseCase {
  constructor(
    @Inject(STATEMENT_REPOSITORY) private readonly statements: StatementRepository,
    @Inject(BOOKINGS_PAUSE) private readonly pause: BookingsPause,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
  ) {}

  /** How many statements moved. */
  async run(now: Date): Promise<number> {
    let moved = 0;
    for (const statement of await this.statements.open()) {
      const { version, month, orgId } = statement.snapshot();
      let changed = false;
      if (now < statementOverdueAt(month)) {
        const n = statementReminderTimes(month).filter((at) => now >= at).length;
        if (n > 0) changed = statement.remind(n, now);
      }
      changed = statement.markOverdue(now) || changed;
      const paused = statement.pauseBookings(now);
      if (!changed && !paused) continue;
      const saved = await this.uow.run(async () => {
        // Moved by someone else meanwhile (a proof, Sernus): the next run looks again.
        if (!(await this.statements.save(statement, version))) return false;
        if (paused) await syncPause(this.statements, this.pause, orgId);
        return true;
      });
      if (saved) moved += 1;
    }
    return moved;
  }
}

/** P12 Admin fees: the Owner and Admins see their business's statements and send transfer proofs. */
@Injectable()
export class StatementsUseCase {
  constructor(
    @Inject(STATEMENT_REPOSITORY) private readonly statements: StatementRepository,
    @Inject(STATEMENT_PROOFS) private readonly proofs: StatementProofs,
    @Inject(BOOKINGS_PAUSE) private readonly pause: BookingsPause,
    @Inject(SERNUS_PAY_TO) private readonly payTo: SernusPayToValue,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async list(member: MemberContext): Promise<ProviderStatements> {
    assertCan(policyFor(member), 'read', subjectOf('AdminFeeStatement', { orgId: member.orgId }));
    const list = await this.statements.ofOrg(member.orgId, PROVIDER_LIST_MAX);
    const oldestFirst = [...list].reverse();
    const paused = oldestFirst.find((s) => s.pausesBookings);
    const overdue = oldestFirst.find((s) => s.snapshot().status === 'overdue');
    const flagged = paused ?? overdue;
    return {
      banner: flagged ? { kind: paused ? 'paused' : 'overdue', statementId: flagged.snapshot().id, reference: flagged.snapshot().reference, dueOn: flagged.snapshot().dueOn } : null,
      statements: list.map(summaryOf),
    };
  }

  async get(member: MemberContext, statementId: string): Promise<StatementView> {
    const statement = await this.ofBusiness(member, statementId);
    assertCan(policyFor(member), 'read', subjectOf('AdminFeeStatement', { orgId: member.orgId }));
    return viewOf(statement, this.statements, this.proofs, this.payTo);
  }

  /** The transfer proof (the uploader's own `payment_proof`): waiting for Sernus's check. */
  async submitProof(member: MemberContext, statementId: string, body: SubmitStatementProofRequest): Promise<StatementView> {
    await this.uow.run(async () => {
      const statement = await this.ofBusiness(member, statementId);
      assertCan(policyFor(member), 'upload_proof', subjectOf('AdminFeeStatement', { orgId: member.orgId }));
      if (statement.snapshot().version !== body.version) throw changed();
      statement.submitProof({ by: member.userId, role: member.role, proofMediaId: body.proofMediaId, now: this.clock.now() });
      if (!(await this.proofs.attach(body.proofMediaId, member.userId, statementId))) {
        throw new RuleViolationError('INVALID_PROOF', 'Upload the proof again: this file can’t be used');
      }
      if (!(await this.statements.save(statement, body.version))) throw changed();
      await syncPause(this.statements, this.pause, member.orgId);
    });
    return viewOf((await this.statements.get(statementId))!, this.statements, this.proofs, this.payTo);
  }

  private async ofBusiness(member: MemberContext, statementId: string): Promise<Statement> {
    const statement = await this.statements.get(statementId);
    if (!statement || statement.snapshot().orgId !== member.orgId) throw notFound();
    return statement;
  }
}

/** S01 Commission: Sernus checks proofs, marks statements paid, rejects proofs and reminds by hand. */
@Injectable()
export class AdminStatementsUseCase {
  constructor(
    @Inject(STATEMENT_REPOSITORY) private readonly statements: StatementRepository,
    @Inject(STATEMENT_PROOFS) private readonly proofs: StatementProofs,
    @Inject(BOOKINGS_PAUSE) private readonly pause: BookingsPause,
    @Inject(SERNUS_PAY_TO) private readonly payTo: SernusPayToValue,
    @Inject(STATEMENT_BUSINESSES) private readonly businesses: StatementBusinesses,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async list(filter: AdminStatementFilter): Promise<AdminStatementSummary[]> {
    const list = await this.statements.list(filter, ADMIN_LIST_MAX);
    const names = await this.businesses.namesOf([...new Set(list.map((s) => s.snapshot().orgId))]);
    return list.map((s) => ({ ...summaryOf(s), orgId: s.snapshot().orgId, businessName: names.get(s.snapshot().orgId) ?? null }));
  }

  async get(statementId: string): Promise<AdminStatementView> {
    const statement = await this.statements.get(statementId);
    if (!statement) throw notFound();
    const orgId = statement.snapshot().orgId;
    const names = await this.businesses.namesOf([orgId]);
    return { ...(await viewOf(statement, this.statements, this.proofs, this.payTo)), orgId, businessName: names.get(orgId) ?? null };
  }

  markPaid(adminId: string, statementId: string, body: AdminStatementVersion): Promise<AdminStatementView> {
    return this.act(adminId, statementId, body.version, 'statement.marked_paid', (s, now) => {
      s.markPaid({ by: adminId, now });
      return {};
    });
  }

  rejectProof(adminId: string, statementId: string, body: AdminRejectStatementProof): Promise<AdminStatementView> {
    return this.act(adminId, statementId, body.version, 'statement.proof_rejected', (s, now) => {
      s.rejectProof({ by: adminId, reason: body.reason, now });
      return { overdue: s.snapshot().status === 'overdue' };
    });
  }

  remind(adminId: string, statementId: string, body: AdminStatementVersion): Promise<AdminStatementView> {
    return this.act(adminId, statementId, body.version, 'statement.reminded', (s, now) => {
      s.remindByHand(now);
      return {};
    });
  }

  private async act(adminId: string, statementId: string, version: number, action: string, change: (s: Statement, now: Date) => AdminAuditRecord['details']): Promise<AdminStatementView> {
    await this.uow.run(async () => {
      const statement = await this.statements.get(statementId);
      if (!statement) throw notFound();
      if (statement.snapshot().version !== version) throw changed();
      const now = this.clock.now();
      const details = change(statement, now);
      const audit: AdminAuditRecord[] = [{ adminId, action, targetType: 'statement', targetId: statementId, details, at: now }];
      if (!(await this.statements.save(statement, version, audit))) throw changed();
      await syncPause(this.statements, this.pause, statement.snapshot().orgId);
    });
    return this.get(statementId);
  }
}

/**
 * The business's `bookings_paused` follows its statements, in the same transaction. The business's lock
 * comes first: two changes to different statements of one business at once (the timer pausing one, a
 * proof on another) would each read the other's change as not yet made, and the last write would win.
 */
const syncPause = async (statements: StatementRepository, pause: BookingsPause, orgId: string) => {
  await statements.lockOrg(orgId);
  await pause.set(orgId, await statements.pausesBookings(orgId));
};

const summaryOf = (statement: Statement): StatementSummary => {
  const s = statement.snapshot();
  return {
    id: s.id,
    reference: s.reference,
    month: s.month,
    status: s.status,
    amountDue: s.amountDue,
    feesTotal: s.feesTotal,
    bookingCount: s.bookingCount,
    sernusRefundsTotal: s.sernusRefundsTotal,
    dueOn: s.dueOn,
    issuedAt: s.issuedAt.toISOString(),
    paidAt: s.paidAt?.toISOString() ?? null,
    bookingsPaused: statement.pausesBookings,
  };
};

const viewOf = async (statement: Statement, statements: StatementRepository, proofs: StatementProofs, payTo: SernusPayToValue): Promise<StatementView> => {
  const s = statement.snapshot();
  const lines = await statements.linesOf(s.id);
  return {
    ...summaryOf(statement),
    version: s.version,
    lines: lines.map((l) => ({ ...l, at: l.at.toISOString() })),
    payTo: OPEN.has(s.status) ? payTo : null,
    proof: s.proofMediaId ? await proofs.proofOf(s.proofMediaId, s.id) : null,
    proofSentAt: s.proofSentAt?.toISOString() ?? null,
    rejection: s.rejectionReason && s.rejectedAt ? { reason: s.rejectionReason, at: s.rejectedAt.toISOString() } : null,
    overdueSince: s.overdueSince?.toISOString() ?? null,
    bookingsPausedAt: s.bookingsPausedAt?.toISOString() ?? null,
  };
};

const notFound = () => new NotFoundError('No such statement');
const changed = () => new ConflictError('This statement was just updated');
