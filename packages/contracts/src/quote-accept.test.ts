import { describe, expect, it } from 'vitest';
import {
  AcceptQuoteRequest,
  DEPOSIT_PAY_HOURS,
  DEPOSIT_RETRY_HOURS,
  DepositView,
  depositConfirmReminderTimes,
  depositDueBy,
  depositReminderTimes,
  depositRetryDueBy,
} from './quote.js';

const HOUR = 3_600_000;
const at = (iso: string) => new Date(iso);

describe('deposit timing (decided 2026-12-31)', () => {
  it('24 hours to pay after accepting, 6 more after a rejection', () => {
    expect(DEPOSIT_PAY_HOURS).toBe(24);
    expect(DEPOSIT_RETRY_HOURS).toBe(6);
  });

  it('due 24 hours after accepting, never past 6 hours before the first day', () => {
    const now = at('2027-01-01T00:00:00.000Z');
    expect(depositDueBy(now, at('2027-01-10T00:00:00.000Z'))).toEqual(new Date(now.getTime() + 24 * HOUR));
    expect(depositDueBy(now, at('2027-01-01T10:00:00.000Z'))).toEqual(at('2027-01-01T10:00:00.000Z'));
  });

  it('after a rejection: the later of the old deadline and 6 hours from now, still capped', () => {
    const now = at('2027-01-01T00:00:00.000Z');
    const latest = at('2027-01-10T00:00:00.000Z');
    expect(depositRetryDueBy(now, at('2027-01-01T20:00:00.000Z'), latest)).toEqual(at('2027-01-01T20:00:00.000Z'));
    expect(depositRetryDueBy(now, at('2027-01-01T02:00:00.000Z'), latest)).toEqual(at('2027-01-01T06:00:00.000Z'));
    expect(depositRetryDueBy(now, at('2026-12-31T20:00:00.000Z'), at('2027-01-01T03:00:00.000Z'))).toEqual(at('2027-01-01T03:00:00.000Z'));
  });

  it('the provider is reminded of a waiting deposit proof 2 hours after it is sent and 6 hours before the first day', () => {
    const sent = at('2027-01-01T00:00:00.000Z');
    expect(depositConfirmReminderTimes(sent, at('2027-01-03T00:00:00.000Z'))).toEqual([at('2027-01-01T02:00:00.000Z'), at('2027-01-03T00:00:00.000Z')]);
    expect(depositConfirmReminderTimes(sent, at('2027-01-01T01:00:00.000Z'))).toEqual([at('2027-01-01T01:00:00.000Z')]);
  });

  it('customer reminders 12 and 2 hours before the deadline, only those still ahead', () => {
    const due = at('2027-01-02T00:00:00.000Z');
    expect(depositReminderTimes(at('2027-01-01T00:00:00.000Z'), due)).toEqual([at('2027-01-01T12:00:00.000Z'), at('2027-01-01T22:00:00.000Z')]);
    expect(depositReminderTimes(at('2027-01-01T18:00:00.000Z'), due)).toEqual([at('2027-01-01T22:00:00.000Z')]);
  });
});

describe('AcceptQuoteRequest', () => {
  it('names the revision seen and needs the terms agreed', () => {
    expect(AcceptQuoteRequest.parse({ version: 1, revision: 2, termsAccepted: true })).toEqual({ version: 1, revision: 2, termsAccepted: true });
    expect(AcceptQuoteRequest.safeParse({ version: 1, revision: 2, termsAccepted: false }).success).toBe(false);
    expect(AcceptQuoteRequest.safeParse({ version: 1, revision: 0, termsAccepted: true }).success).toBe(false);
  });

  it('the deposit on a booking: amount, the balance left, deadline (null while a proof waits) and when it was paid', () => {
    const view = { amount: 2_700_000, balance: 6_300_000, dueBy: null, proofWaiting: true, paidAt: null };
    expect(DepositView.parse(view)).toEqual(view);
    const { balance: _balance, ...withoutBalance } = view;
    expect(DepositView.safeParse(withoutBalance).success).toBe(false);
  });
});
