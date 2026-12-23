import { describe, expect, it } from 'vitest';
import {
  AdminRejectStatementProof,
  AdminStatementFilter,
  ProviderStatements,
  STATEMENT_DUE_DAY,
  STATEMENT_PAUSE_DAYS,
  STATEMENT_REMINDER_DAYS,
  StatementMonth,
  StatementReference,
  SubmitStatementProofRequest,
} from './statements.js';

const id = '0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';

describe('admin fee statements (13.2)', () => {
  it('references are ADM-YYMM-NNNN, five digits past 9999', () => {
    expect(StatementReference.safeParse('ADM-2701-0012').success).toBe(true);
    expect(StatementReference.safeParse('ADM-2701-10000').success).toBe(true);
    expect(StatementReference.safeParse('RPT-2701-0012').success).toBe(false);
  });

  it('a statement month is YYYY-MM', () => {
    expect(StatementMonth.safeParse('2027-01').success).toBe(true);
    expect(StatementMonth.safeParse('2027-13').success).toBe(false);
    expect(StatementMonth.safeParse('2027-1').success).toBe(false);
  });

  it('the rules the owner decided: due the 15th, reminders the 12th and 15th, paused 7 days after', () => {
    expect(STATEMENT_DUE_DAY).toBe(15);
    expect(STATEMENT_REMINDER_DAYS).toEqual([12, 15]);
    expect(STATEMENT_PAUSE_DAYS).toBe(7);
  });

  it('a proof names the version seen and an uploaded file', () => {
    expect(SubmitStatementProofRequest.safeParse({ version: 0, proofMediaId: id }).success).toBe(true);
    expect(SubmitStatementProofRequest.safeParse({ proofMediaId: id }).success).toBe(false);
  });

  it('Sernus rejects a proof with a reason', () => {
    expect(AdminRejectStatementProof.safeParse({ version: 1, reason: 'The amount is Rp 5.000 short' }).success).toBe(true);
    expect(AdminRejectStatementProof.safeParse({ version: 1, reason: '  ' }).success).toBe(false);
    expect(AdminRejectStatementProof.safeParse({ version: 1, reason: 'x'.repeat(501) }).success).toBe(false);
  });

  it('the admin list filters by status and month', () => {
    expect(AdminStatementFilter.parse({})).toEqual({});
    expect(AdminStatementFilter.parse({ status: 'proof_sent', month: '2027-01' })).toEqual({ status: 'proof_sent', month: '2027-01' });
    expect(AdminStatementFilter.safeParse({ status: 'late' }).success).toBe(false);
  });

  it('the provider list carries the banner for an overdue or paused statement', () => {
    expect(ProviderStatements.safeParse({ banner: { kind: 'paused', statementId: id, reference: 'ADM-2701-0012', dueOn: '2027-02-15' }, statements: [] }).success).toBe(true);
    expect(ProviderStatements.safeParse({ banner: null, statements: [] }).success).toBe(true);
  });
});
