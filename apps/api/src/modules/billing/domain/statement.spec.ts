import { describe, expect, it } from 'vitest';
import { ForbiddenError, RuleViolationError } from '../../../shared/domain/errors.js';
import { Statement } from './statement.js';

const ORG = '0190a1b2-0000-7000-8000-00000000000a';
const OWNER = '0190a1b2-0000-7000-8000-0000000000e1';
const SERNUS = '0190a1b2-0000-7000-8000-0000000000a1';
const PROOF = '0190a1b2-0000-7000-8000-0000000000f1';
const ID = '0190a1b2-0000-7000-8000-000000000051';
const wib = (s: string) => new Date(`${s}+07:00`);
const ISSUED = wib('2027-02-01T00:10:00');

const issue = (fees = 25_000, refunds = 0) =>
  Statement.issue({ id: ID, orgId: ORG, month: '2027-01', reference: 'ADM-2701-0001', feesTotal: fees, bookingCount: 5, sernusRefundsTotal: refunds, now: ISSUED });

const due = () => {
  const s = issue();
  s.pullEvents();
  return s;
};

const codeOf = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    if (e instanceof RuleViolationError) return e.code;
    throw e;
  }
  return 'no error';
};

describe('Statement (admin fee statements, 13.2)', () => {
  it('issued with the fees plus Sernus-paid refunds due on the 15th (StatementIssued)', () => {
    const s = issue(25_000, 150_000);
    expect(s.snapshot()).toMatchObject({ status: 'due', amountDue: 175_000, feesTotal: 25_000, sernusRefundsTotal: 150_000, dueOn: '2027-02-15', version: 0, issuedAt: ISSUED });
    expect(s.pullEvents()).toMatchObject([{ type: 'StatementIssued', payload: { statementId: ID, orgId: ORG, month: '2027-01', reference: 'ADM-2701-0001', amountDue: 175_000, dueOn: '2027-02-15', waived: false } }]);
  });

  it('nothing due is Waived; a Sernus-paid refund is owed even while fees are waived', () => {
    const waived = issue(0, 0);
    expect(waived.snapshot().status).toBe('waived');
    expect(waived.pullEvents()).toMatchObject([{ type: 'StatementIssued', payload: { waived: true, amountDue: 0 } }]);
    expect(issue(0, 50_000).snapshot()).toMatchObject({ status: 'due', amountDue: 50_000 });
  });

  it('the Owner or an Admin sends the proof; an Operator can’t; a new proof clears a rejection', () => {
    const s = due();
    expect(() => s.submitProof({ by: OWNER, role: 'operator', proofMediaId: PROOF, now: wib('2027-02-10T10:00:00') })).toThrow(ForbiddenError);
    s.submitProof({ by: OWNER, role: 'owner', proofMediaId: PROOF, now: wib('2027-02-10T10:00:00') });
    expect(s.snapshot()).toMatchObject({ status: 'proof_sent', proofMediaId: PROOF, proofSentBy: OWNER, proofSentAt: wib('2027-02-10T10:00:00'), rejectionReason: null });
    expect(s.pullEvents()).toMatchObject([{ type: 'StatementProofSent', payload: { statementId: ID, orgId: ORG, by: OWNER } }]);
    expect(codeOf(() => s.submitProof({ by: OWNER, role: 'admin', proofMediaId: PROOF, now: wib('2027-02-10T11:00:00') }))).toBe('STATEMENT_NOT_DUE');
    expect(codeOf(() => issue(0).submitProof({ by: OWNER, role: 'owner', proofMediaId: PROOF, now: ISSUED }))).toBe('STATEMENT_NOT_DUE');
  });

  it('Sernus rejects a proof: back to due before the 16th, with its reason', () => {
    const s = due();
    s.submitProof({ by: OWNER, role: 'owner', proofMediaId: PROOF, now: wib('2027-02-10T10:00:00') });
    s.pullEvents();
    s.rejectProof({ by: SERNUS, reason: 'Amount short', now: wib('2027-02-11T10:00:00') });
    expect(s.snapshot()).toMatchObject({ status: 'due', rejectionReason: 'Amount short', rejectedAt: wib('2027-02-11T10:00:00'), overdueSince: null });
    expect(s.pullEvents()).toMatchObject([{ type: 'StatementProofRejected', payload: { statementId: ID, orgId: ORG, overdue: false } }]);
    expect(codeOf(() => s.rejectProof({ by: SERNUS, reason: 'again', now: wib('2027-02-11T11:00:00') }))).toBe('NO_PROOF');
  });

  it('each rejection starts a new round: events name it, so the Needs action item opens again', () => {
    const s = due();
    expect(s.snapshot().proofRejections).toBe(0);
    s.submitProof({ by: OWNER, role: 'owner', proofMediaId: PROOF, now: wib('2027-02-10T10:00:00') });
    s.rejectProof({ by: SERNUS, reason: 'Amount short', now: wib('2027-02-11T10:00:00') });
    s.remindByHand(wib('2027-02-11T11:00:00'));
    s.submitProof({ by: OWNER, role: 'owner', proofMediaId: PROOF, now: wib('2027-02-12T10:00:00') });
    s.markPaid({ by: SERNUS, now: wib('2027-02-13T10:00:00') });
    expect(s.snapshot().proofRejections).toBe(1);
    expect(s.pullEvents().map((e) => [e.type, (e.payload as { round: number }).round])).toEqual([
      ['StatementProofSent', 0],
      ['StatementProofRejected', 1],
      ['StatementReminderDue', 1],
      ['StatementProofSent', 1],
      ['StatementPaid', 1],
    ]);
  });

  it('a proof rejected after the due date is overdue at once, and after the 22nd pauses bookings at once', () => {
    const late = due();
    late.submitProof({ by: OWNER, role: 'owner', proofMediaId: PROOF, now: wib('2027-02-15T20:00:00') });
    late.pullEvents();
    late.rejectProof({ by: SERNUS, reason: 'Not received', now: wib('2027-02-16T09:00:00') });
    expect(late.snapshot()).toMatchObject({ status: 'overdue', overdueSince: wib('2027-02-16T09:00:00'), bookingsPausedAt: null });
    expect(late.pausesBookings).toBe(false);

    const later = due();
    later.submitProof({ by: OWNER, role: 'owner', proofMediaId: PROOF, now: wib('2027-02-15T20:00:00') });
    later.pullEvents();
    later.rejectProof({ by: SERNUS, reason: 'Not received', now: wib('2027-02-22T00:00:00') });
    expect(later.snapshot()).toMatchObject({ status: 'overdue', bookingsPausedAt: wib('2027-02-22T00:00:00') });
    expect(later.pausesBookings).toBe(true);
    expect(later.pullEvents().map((e) => e.type)).toEqual(['StatementProofRejected', 'StatementBookingsPaused']);
  });

  it('only the first proof lifts a pause: one sent after a rejection keeps it until paid (decided 2026-12-23)', () => {
    const s = due();
    s.markOverdue(wib('2027-02-16T00:00:00'));
    s.pauseBookings(wib('2027-02-22T00:00:00'));
    s.submitProof({ by: OWNER, role: 'owner', proofMediaId: PROOF, now: wib('2027-02-22T08:00:00') });
    expect(s.pausesBookings).toBe(false);
    s.rejectProof({ by: SERNUS, reason: 'Not received', now: wib('2027-02-22T10:00:00') });
    expect(s.pausesBookings).toBe(true);
    s.submitProof({ by: OWNER, role: 'owner', proofMediaId: PROOF, now: wib('2027-02-22T11:00:00') });
    expect(s.snapshot().status).toBe('proof_sent');
    expect(s.pausesBookings).toBe(true);
    s.markPaid({ by: SERNUS, now: wib('2027-02-23T09:00:00') });
    expect(s.pausesBookings).toBe(false);
  });

  it('a proof sent after a rejection doesn’t hold off the pause on the 22nd; a first one does', () => {
    const resent = due();
    resent.submitProof({ by: OWNER, role: 'owner', proofMediaId: PROOF, now: wib('2027-02-10T08:00:00') });
    resent.rejectProof({ by: SERNUS, reason: 'Amount short', now: wib('2027-02-10T10:00:00') });
    resent.submitProof({ by: OWNER, role: 'owner', proofMediaId: PROOF, now: wib('2027-02-10T11:00:00') });
    resent.pullEvents();
    expect(resent.pauseBookings(wib('2027-02-21T23:59:59'))).toBe(false);
    expect(resent.pauseBookings(wib('2027-02-22T00:00:00'))).toBe(true);
    expect(resent.snapshot()).toMatchObject({ status: 'proof_sent', bookingsPausedAt: wib('2027-02-22T00:00:00') });
    expect(resent.pausesBookings).toBe(true);
    expect(resent.pullEvents().map((e) => e.type)).toEqual(['StatementBookingsPaused']);

    const first = due();
    first.submitProof({ by: OWNER, role: 'owner', proofMediaId: PROOF, now: wib('2027-02-10T08:00:00') });
    expect(first.pauseBookings(wib('2027-02-22T00:00:00'))).toBe(false);
  });

  it('overdue from 00:00 WIB on the 16th, only while due (a proof waiting stops it)', () => {
    const s = due();
    expect(s.markOverdue(wib('2027-02-15T23:59:59'))).toBe(false);
    expect(s.markOverdue(wib('2027-02-16T00:00:00'))).toBe(true);
    expect(s.snapshot()).toMatchObject({ status: 'overdue', overdueSince: wib('2027-02-16T00:00:00') });
    expect(s.pullEvents()).toMatchObject([{ type: 'StatementOverdue', payload: { statementId: ID, orgId: ORG, reference: 'ADM-2701-0001', dueOn: '2027-02-15' } }]);
    expect(s.markOverdue(wib('2027-02-17T00:00:00'))).toBe(false);

    const waiting = due();
    waiting.submitProof({ by: OWNER, role: 'owner', proofMediaId: PROOF, now: wib('2027-02-15T20:00:00') });
    expect(waiting.markOverdue(wib('2027-02-16T00:00:00'))).toBe(false);
  });

  it('bookings pause from 00:00 WIB on the 22nd while overdue, once', () => {
    const s = due();
    s.markOverdue(wib('2027-02-16T00:00:00'));
    s.pullEvents();
    expect(s.pauseBookings(wib('2027-02-21T23:59:59'))).toBe(false);
    expect(s.pauseBookings(wib('2027-02-22T00:00:00'))).toBe(true);
    expect(s.pausesBookings).toBe(true);
    expect(s.pullEvents()).toMatchObject([{ type: 'StatementBookingsPaused', payload: { statementId: ID, orgId: ORG } }]);
    expect(s.pauseBookings(wib('2027-02-23T00:00:00'))).toBe(false);
    expect(due().pauseBookings(wib('2027-02-22T00:00:00'))).toBe(false);
  });

  it('a proof sent on a paused statement lifts the pause while it waits; rejected, it pauses again', () => {
    const s = due();
    s.markOverdue(wib('2027-02-16T00:00:00'));
    s.pauseBookings(wib('2027-02-22T00:00:00'));
    s.submitProof({ by: OWNER, role: 'admin', proofMediaId: PROOF, now: wib('2027-02-23T08:00:00') });
    expect(s.pausesBookings).toBe(false);
    s.rejectProof({ by: SERNUS, reason: 'Not received', now: wib('2027-02-23T10:00:00') });
    expect(s.snapshot()).toMatchObject({ status: 'overdue', overdueSince: wib('2027-02-16T00:00:00') });
    expect(s.pausesBookings).toBe(true);
  });

  it('Sernus marks it paid from due, proof sent or overdue; it no longer pauses bookings', () => {
    const s = due();
    s.markOverdue(wib('2027-02-16T00:00:00'));
    s.pauseBookings(wib('2027-02-22T00:00:00'));
    s.pullEvents();
    s.markPaid({ by: SERNUS, now: wib('2027-02-23T10:00:00') });
    expect(s.snapshot()).toMatchObject({ status: 'paid', paidAt: wib('2027-02-23T10:00:00'), paidBy: SERNUS });
    expect(s.pausesBookings).toBe(false);
    expect(s.pullEvents()).toMatchObject([{ type: 'StatementPaid', payload: { statementId: ID, orgId: ORG, amountDue: 25_000 } }]);
    expect(codeOf(() => s.markPaid({ by: SERNUS, now: wib('2027-02-23T11:00:00') }))).toBe('STATEMENT_NOT_DUE');
    expect(codeOf(() => issue(0).markPaid({ by: SERNUS, now: ISSUED }))).toBe('STATEMENT_NOT_DUE');
  });

  it('automatic reminders: each once, only while due', () => {
    const s = due();
    expect(s.remind(1, wib('2027-02-12T09:00:00'))).toBe(true);
    expect(s.remind(1, wib('2027-02-12T09:15:00'))).toBe(false);
    expect(s.pullEvents()).toMatchObject([{ type: 'StatementReminderDue', payload: { statementId: ID, orgId: ORG, n: 1, manual: false } }]);
    expect(s.snapshot().remindersSent).toBe(1);
    s.submitProof({ by: OWNER, role: 'owner', proofMediaId: PROOF, now: wib('2027-02-13T10:00:00') });
    expect(s.remind(2, wib('2027-02-15T09:00:00'))).toBe(false);
  });

  it('Sernus reminds by hand while due or overdue', () => {
    const s = due();
    s.remindByHand(wib('2027-02-05T10:00:00'));
    expect(s.pullEvents()).toMatchObject([{ type: 'StatementReminderDue', payload: { manual: true, n: 0 } }]);
    expect(codeOf(() => issue(0).remindByHand(ISSUED))).toBe('STATEMENT_NOT_DUE');
  });
});
