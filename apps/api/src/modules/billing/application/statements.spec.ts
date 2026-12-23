import { beforeEach, describe, expect, it } from 'vitest';
import {
  FakeAdminFeeEntries,
  FakeBookingsPause,
  FakeSernusRefundSource,
  FakeStatementBookings,
  FakeStatementBusinesses,
  FakeStatementProofs,
  FakeStatementReferences,
  InMemoryStatements,
} from '../../../../test/fakes/statements.fakes.js';
import { FakeClock } from '../../../../test/fakes/identity.fakes.js';
import { FakeUnitOfWork } from '../../../../test/fakes/scheduling.fakes.js';
import type { MemberContext } from '../../../shared/application/access/provider-policy.js';
import { ConflictError, ForbiddenError, NotFoundError, RuleViolationError } from '../../../shared/domain/errors.js';
import { AdminStatementsUseCase, IssueStatementsUseCase, SernusRefunds, StatementsUseCase, StatementTimersUseCase } from './statements.js';

const ORG = '0190a1b2-0000-7000-8000-00000000000a';
const ORG2 = '0190a1b2-0000-7000-8000-00000000000b';
const IDLE = '0190a1b2-0000-7000-8000-00000000000c';
const OWNER = '0190a1b2-0000-7000-8000-0000000000e1';
const SERNUS = '0190a1b2-0000-7000-8000-0000000000a1';
const PROOF = '0190a1b2-0000-7000-8000-0000000000f1';
const B = (n: number) => `0190a1b2-0000-7000-8000-00000000b${String(n).padStart(3, '0')}`;
const wib = (s: string) => new Date(`${s}+07:00`);
const PAY_TO = { bankName: 'BCA', accountNumber: '1234567890', accountHolder: 'PT Sernus' };

const owner: MemberContext = { userId: OWNER, orgId: ORG, role: 'owner' };
const admin: MemberContext = { userId: OWNER, orgId: ORG, role: 'admin' };
const operator: MemberContext = { userId: OWNER, orgId: ORG, role: 'operator' };

let statements: InMemoryStatements;
let references: FakeStatementReferences;
let entries: FakeAdminFeeEntries;
let refundSource: FakeSernusRefundSource;
let pause: FakeBookingsPause;
let proofs: FakeStatementProofs;
let businesses: FakeStatementBusinesses;
let clock: FakeClock;
let issuer: IssueStatementsUseCase;
let timers: StatementTimersUseCase;
let provider: StatementsUseCase;
let sernus: AdminStatementsUseCase;

const fee = (bookingId: string, orgId: string, at: Date, amount = 5_000) => entries.entries.push({ bookingId, orgId, amount, waived: amount === 0, completedAt: at });
const FEB_1 = wib('2027-02-01T00:10:00');

/** January: ORG has two fees and a Sernus-paid refund; ORG2 one waived fee; IDLE nothing. */
const seedJanuary = () => {
  fee(B(1), ORG, wib('2027-01-05T10:00:00'));
  fee(B(2), ORG, wib('2027-01-31T23:30:00'));
  fee(B(3), ORG, wib('2027-02-01T00:30:00'));
  fee(B(4), ORG2, wib('2027-01-10T10:00:00'), 0);
  refundSource.refunds.push({ refundRequestId: B(90), reportId: B(91), reportReference: 'RPT-2701-0003', orgId: ORG, bookingId: B(1), amount: 150_000, paidAt: wib('2027-01-20T12:00:00') });
};
const january = async () => {
  seedJanuary();
  await issuer.issue(FEB_1);
  const [due] = await statements.ofOrg(ORG, 1);
  return due!;
};

beforeEach(() => {
  statements = new InMemoryStatements();
  references = new FakeStatementReferences();
  entries = new FakeAdminFeeEntries();
  refundSource = new FakeSernusRefundSource();
  pause = new FakeBookingsPause();
  proofs = new FakeStatementProofs();
  businesses = new FakeStatementBusinesses();
  businesses.names.set(ORG, 'Sejuk AC');
  clock = new FakeClock(FEB_1);
  const refunds = new SernusRefunds();
  refunds.register(refundSource);
  const uow = new FakeUnitOfWork();
  issuer = new IssueStatementsUseCase(statements, references, entries, refunds, new FakeStatementBookings(), uow);
  timers = new StatementTimersUseCase(statements, pause, uow);
  provider = new StatementsUseCase(statements, proofs, pause, PAY_TO, uow, clock);
  sernus = new AdminStatementsUseCase(statements, proofs, pause, PAY_TO, businesses, uow, clock);
});

describe('issuing on the 1st (WIB)', () => {
  it('last month’s fees plus Sernus-paid refunds, per business with activity; none for an idle one', async () => {
    seedJanuary();
    expect(await issuer.issue(FEB_1)).toBe(2);
    const [s] = await statements.ofOrg(ORG, 5);
    expect(s!.snapshot()).toMatchObject({ month: '2027-01', status: 'due', feesTotal: 10_000, bookingCount: 2, sernusRefundsTotal: 150_000, amountDue: 160_000, dueOn: '2027-02-15' });
    expect((await statements.ofOrg(ORG2, 5))[0]!.snapshot()).toMatchObject({ status: 'waived', amountDue: 0, bookingCount: 1 });
    expect(await statements.ofOrg(IDLE, 5)).toEqual([]);
    expect(statements.events.filter((e) => e.type === 'StatementIssued')).toHaveLength(2);
  });

  it('31 Jan 23:30 WIB is January’s; 1 Feb 00:30 WIB waits for February’s statement', async () => {
    const s = await january();
    expect((await statements.linesOf(s.snapshot().id)).filter((l) => l.kind === 'admin_fee').map((l) => l.bookingId)).toEqual([B(1), B(2)]);
  });

  it('lines keep the booking reference and title, and the report reference of a Sernus refund', async () => {
    const s = await january();
    expect(await statements.linesOf(s.snapshot().id)).toEqual([
      { kind: 'admin_fee', bookingId: B(1), reportId: null, reference: 'SRN-2701-b001', title: 'Service b001', amount: 5_000, waived: false, at: wib('2027-01-05T10:00:00') },
      { kind: 'admin_fee', bookingId: B(2), reportId: null, reference: 'SRN-2701-b002', title: 'Service b002', amount: 5_000, waived: false, at: wib('2027-01-31T23:30:00') },
      { kind: 'sernus_refund', bookingId: B(1), reportId: B(91), reference: 'RPT-2701-0003', title: null, amount: 150_000, waived: false, at: wib('2027-01-20T12:00:00') },
    ]);
  });

  it('numbers ADM-YYMM-NNNN per month, and runs again without issuing twice (catches up a missed run)', async () => {
    await january();
    expect((await statements.list({ month: '2027-01' }, 10)).map((s) => s.snapshot().reference).sort()).toEqual(['ADM-2701-0001', 'ADM-2701-0002']);
    expect(await issuer.issue(wib('2027-02-03T08:00:00'))).toBe(0);
    expect(statements.rows.size).toBe(2);
  });

  it('counts businesses still missing last month’s statement (the Statement job missed alert)', async () => {
    fee(B(1), ORG, wib('2027-01-05T10:00:00'));
    expect(await issuer.missing(FEB_1)).toBe(1);
    await issuer.issue(FEB_1);
    expect(await issuer.missing(FEB_1)).toBe(0);
  });
});

describe('reminders, overdue and the pause', () => {
  it('reminds at 09:00 WIB on the 12th and the 15th, once each', async () => {
    await january();
    await timers.run(wib('2027-02-12T08:59:00'));
    await timers.run(wib('2027-02-12T09:00:00'));
    await timers.run(wib('2027-02-12T09:15:00'));
    await timers.run(wib('2027-02-15T09:00:00'));
    expect(statements.events.filter((e) => e.type === 'StatementReminderDue').map((e) => (e.payload as { n: number }).n)).toEqual([1, 2]);
  });

  it('overdue from the 16th; bookings pause from the 22nd (the business is told to pause)', async () => {
    const s = await january();
    await timers.run(wib('2027-02-16T00:05:00'));
    expect((await statements.get(s.snapshot().id))!.snapshot().status).toBe('overdue');
    expect(pause.paused.get(ORG)).toBeUndefined();
    await timers.run(wib('2027-02-22T00:05:00'));
    expect(pause.paused.get(ORG)).toBe(true);
    expect(statements.events.map((e) => e.type)).toContain('StatementBookingsPaused');
  });

  it('a first run late on the 23rd moves straight to overdue and paused, without reminders', async () => {
    await january();
    await timers.run(wib('2027-02-23T10:00:00'));
    expect(statements.events.filter((e) => e.type !== 'StatementIssued').map((e) => e.type)).toEqual(['StatementOverdue', 'StatementBookingsPaused']);
    expect(pause.paused.get(ORG)).toBe(true);
  });

  it('a proof waiting stops the clock', async () => {
    const s = await january();
    await provider.submitProof(owner, s.snapshot().id, { version: 0, proofMediaId: PROOF });
    await timers.run(wib('2027-02-23T10:00:00'));
    expect((await statements.get(s.snapshot().id))!.snapshot().status).toBe('proof_sent');
  });
});

describe('P12 Admin fees (the Owner and Admins)', () => {
  it('lists the business’s statements with the banner for an overdue or paused one; Operators can’t', async () => {
    const s = await january();
    expect(await provider.list(owner)).toMatchObject({ banner: null, statements: [{ reference: s.snapshot().reference, status: 'due', amountDue: 160_000 }] });
    await timers.run(wib('2027-02-16T00:05:00'));
    expect((await provider.list(admin)).banner).toEqual({ kind: 'overdue', statementId: s.snapshot().id, reference: s.snapshot().reference, dueOn: '2027-02-15' });
    await timers.run(wib('2027-02-22T00:05:00'));
    expect((await provider.list(admin)).banner?.kind).toBe('paused');
    await expect(provider.list(operator)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('a statement with its lines and where to pay; another business’s is not found', async () => {
    const s = await january();
    const view = await provider.get(owner, s.snapshot().id);
    expect(view).toMatchObject({ version: 0, payTo: PAY_TO, proof: null, rejection: null, bookingsPaused: false });
    expect(view.lines).toHaveLength(3);
    await expect(provider.get({ ...owner, orgId: ORG2 }, s.snapshot().id)).rejects.toBeInstanceOf(NotFoundError);
    const waived = (await statements.ofOrg(ORG2, 1))[0]!;
    expect((await provider.get({ ...owner, orgId: ORG2 }, waived.snapshot().id)).payTo).toBeNull();
  });

  it('sends the proof (the version seen); a stale screen or an unusable file is refused', async () => {
    const s = await january();
    const id = s.snapshot().id;
    proofs.bad.add(B(99));
    await expect(provider.submitProof(owner, id, { version: 0, proofMediaId: B(99) })).rejects.toMatchObject({ code: 'INVALID_PROOF' });
    const view = await provider.submitProof(owner, id, { version: 0, proofMediaId: PROOF });
    expect(view).toMatchObject({ status: 'proof_sent', version: 1, proof: { id: PROOF } });
    await expect(provider.submitProof(owner, id, { version: 0, proofMediaId: PROOF })).rejects.toBeInstanceOf(ConflictError);
    await expect(provider.submitProof(operator, id, { version: 1, proofMediaId: PROOF })).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('every pause recompute holds the business’s lock first (the timer too), so two changes can’t cross', async () => {
    const s = await january();
    await timers.run(wib('2027-02-22T00:05:00'));
    clock.set(wib('2027-02-22T08:00:00'));
    await provider.submitProof(owner, s.snapshot().id, { version: 1, proofMediaId: PROOF });
    await sernus.markPaid(SERNUS, s.snapshot().id, { version: 2 });
    expect(statements.calls).toEqual([`lock:${ORG}`, `pauses:${ORG}`, `lock:${ORG}`, `pauses:${ORG}`, `lock:${ORG}`, `pauses:${ORG}`]);
  });

  it('a proof after a rejection keeps bookings paused, with the paused banner', async () => {
    const s = await january();
    const id = s.snapshot().id;
    await timers.run(wib('2027-02-22T00:05:00'));
    clock.set(wib('2027-02-22T08:00:00'));
    await provider.submitProof(owner, id, { version: 1, proofMediaId: PROOF });
    await sernus.rejectProof(SERNUS, id, { version: 2, reason: 'Not received' });
    expect(pause.paused.get(ORG)).toBe(true);
    await provider.submitProof(owner, id, { version: 3, proofMediaId: PROOF });
    expect(pause.paused.get(ORG)).toBe(true);
    expect((await provider.list(owner)).banner).toMatchObject({ kind: 'paused', statementId: id });

  });

  it('the timer pauses a statement whose proof after a rejection is still waiting on the 22nd', async () => {
    const s = await january();
    const id = s.snapshot().id;
    clock.set(wib('2027-02-10T08:00:00'));
    await provider.submitProof(owner, id, { version: 0, proofMediaId: PROOF });
    await sernus.rejectProof(SERNUS, id, { version: 1, reason: 'Amount short' });
    await provider.submitProof(owner, id, { version: 2, proofMediaId: PROOF });
    await timers.run(wib('2027-02-22T00:05:00'));
    expect(pause.paused.get(ORG)).toBe(true);
    expect((await statements.get(id))!.snapshot()).toMatchObject({ status: 'proof_sent' });
  });

  it('a proof on a paused statement lifts the pause while Sernus checks it', async () => {
    const s = await january();
    await timers.run(wib('2027-02-22T00:05:00'));
    clock.set(wib('2027-02-22T08:00:00'));
    await provider.submitProof(owner, s.snapshot().id, { version: 1, proofMediaId: PROOF });
    expect(pause.paused.get(ORG)).toBe(false);
  });
});

describe('S01 Commission (Sernus)', () => {
  const overdueAndPaused = async () => {
    const s = await january();
    await timers.run(wib('2027-02-22T00:05:00'));
    clock.set(wib('2027-02-23T10:00:00'));
    return (await statements.get(s.snapshot().id))!;
  };

  it('lists by status and month with the business name, and opens one', async () => {
    const s = await january();
    expect(await sernus.list({ status: 'due' })).toMatchObject([{ id: s.snapshot().id, orgId: ORG, businessName: 'Sejuk AC' }]);
    expect(await sernus.list({ month: '2026-12' })).toEqual([]);
    expect(await sernus.get(s.snapshot().id)).toMatchObject({ orgId: ORG, businessName: 'Sejuk AC', payTo: PAY_TO });
  });

  it('marks it paid: bookings resume when nothing else keeps them paused; in the admin log', async () => {
    const s = await overdueAndPaused();
    const view = await sernus.markPaid(SERNUS, s.snapshot().id, { version: s.snapshot().version });
    expect(view).toMatchObject({ status: 'paid', payTo: null, bookingsPaused: false });
    expect(pause.paused.get(ORG)).toBe(false);
    expect(statements.audit).toMatchObject([{ adminId: SERNUS, action: 'statement.marked_paid', targetType: 'statement', targetId: s.snapshot().id }]);
  });

  it('paying one statement keeps bookings paused while another still pauses them', async () => {
    await overdueAndPaused();
    fee(B(5), ORG, wib('2027-02-10T10:00:00'));
    await issuer.issue(wib('2027-03-01T00:10:00'));
    await timers.run(wib('2027-03-22T00:05:00'));
    const [march, january_] = await statements.ofOrg(ORG, 2);
    expect(march!.snapshot().month).toBe('2027-02');
    await sernus.markPaid(SERNUS, january_!.snapshot().id, { version: january_!.snapshot().version });
    expect(pause.paused.get(ORG)).toBe(true);
  });

  it('rejects a proof with a reason: overdue past the 22nd pauses bookings again', async () => {
    const s = await overdueAndPaused();
    await provider.submitProof(owner, s.snapshot().id, { version: s.snapshot().version, proofMediaId: PROOF });
    expect(pause.paused.get(ORG)).toBe(false);
    const sent = (await statements.get(s.snapshot().id))!.snapshot();
    const view = await sernus.rejectProof(SERNUS, sent.id, { version: sent.version, reason: 'Not received' });
    expect(view).toMatchObject({ status: 'overdue', rejection: { reason: 'Not received' }, bookingsPaused: true });
    expect(pause.paused.get(ORG)).toBe(true);
    expect(statements.audit.at(-1)).toMatchObject({ action: 'statement.proof_rejected', details: { overdue: true } });
  });

  it('reminds by hand; a stale version is a conflict; a paid one can’t be reminded', async () => {
    const s = await january();
    await sernus.remind(SERNUS, s.snapshot().id, { version: 0 });
    expect(statements.events.at(-1)).toMatchObject({ type: 'StatementReminderDue', payload: { manual: true } });
    await expect(sernus.remind(SERNUS, s.snapshot().id, { version: 0 })).rejects.toBeInstanceOf(ConflictError);
    await sernus.markPaid(SERNUS, s.snapshot().id, { version: 1 });
    await expect(sernus.remind(SERNUS, s.snapshot().id, { version: 2 })).rejects.toBeInstanceOf(RuleViolationError);
    await expect(sernus.get(B(77))).rejects.toBeInstanceOf(NotFoundError);
  });
});
