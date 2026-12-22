import { describe, expect, it } from 'vitest';
import { RefundRequest, refundRequestTimes } from './refund-request.js';

const now = new Date('2027-01-05T03:00:00Z'); // 10:00 WIB, Tue 5 Jan
const ids = {
  id: '0190a1b2-0000-7000-8000-0000000000a1',
  report: '0190a1b2-0000-7000-8000-0000000000a2',
  booking: '0190a1b2-0000-7000-8000-0000000000a3',
  org: '0190a1b2-0000-7000-8000-0000000000a4',
  customer: '0190a1b2-0000-7000-8000-0000000000a5',
  admin: '0190a1b2-0000-7000-8000-0000000000a6',
  owner: '0190a1b2-0000-7000-8000-0000000000a7',
  proof: '0190a1b2-0000-7000-8000-0000000000a8',
};

const requested = (payBy = '2027-01-08') =>
  RefundRequest.request({ id: ids.id, reportId: ids.report, bookingId: ids.booking, orgId: ids.org, customerId: ids.customer, amount: 150_000, payBy, timeZone: 'Asia/Jakarta', by: ids.admin, now });

const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return (e as { code?: string }).code ?? (e as Error).name;
  }
  return 'none';
};

describe('RefundRequest (13.1)', () => {
  it('RP-03: due at the end of the pay-by day on the provider’s calendar; reminded the day before and on the day at 09:00', () => {
    const r = requested();
    expect(r.snapshot()).toMatchObject({ status: 'requested', dueAt: new Date('2027-01-08T17:00:00Z') });
    expect(refundRequestTimes('2027-01-08', 'Asia/Jakarta')).toEqual({
      reminders: [new Date('2027-01-07T02:00:00Z'), new Date('2027-01-08T02:00:00Z')],
      dueAt: new Date('2027-01-08T17:00:00Z'),
    });
    expect(r.pullEvents()).toMatchObject([{ type: 'RefundRequested', payload: { amount: 150_000, payBy: '2027-01-08', orgId: ids.org } }]);
  });

  it('pay-by is today or later (provider’s calendar), at most 30 days ahead; the amount is above 0', () => {
    expect(code(() => requested('2027-01-04'))).toBe('PAY_BY_INVALID');
    expect(requested('2027-01-05').snapshot().status).toBe('requested');
    expect(requested('2027-02-04').snapshot().status).toBe('requested');
    expect(code(() => requested('2027-02-05'))).toBe('PAY_BY_INVALID');
    expect(code(() => RefundRequest.request({ ...requested().snapshot(), amount: 0, by: ids.admin, now }))).toBe('INVALID_REFUND');
  });

  it('the Owner or an Admin uploads the proof: refunded; late (after a miss) still counts until Sernus pays', () => {
    const r = requested();
    r.pullEvents();
    expect(code(() => r.record({ by: ids.owner, role: 'operator', proofMediaId: ids.proof, now }))).toBe('FORBIDDEN');
    r.record({ by: ids.owner, role: 'owner', proofMediaId: ids.proof, now });
    expect(r.snapshot()).toMatchObject({ status: 'refunded', paidBy: ids.owner, proofMediaId: ids.proof });
    expect(r.pullEvents()).toMatchObject([{ type: 'RefundRequestPaid', payload: { byProvider: true } }]);
    expect(code(() => r.record({ by: ids.owner, role: 'owner', proofMediaId: ids.proof, now }))).toBe('REFUND_DONE');
    const late = requested();
    late.miss({ now: new Date('2027-01-08T17:00:00Z') });
    late.record({ by: ids.owner, role: 'admin', proofMediaId: ids.proof, now: new Date('2027-01-09T01:00:00Z') });
    expect(late.snapshot().status).toBe('refunded');
  });

  it('RP-04: missed only from the end of the day; then Sernus pays with its own proof', () => {
    const r = requested();
    r.pullEvents();
    expect(r.miss({ now: new Date('2027-01-08T16:59:59Z') })).toBe(false);
    expect(code(() => r.paidBySernus({ by: ids.admin, proofMediaId: ids.proof, now }))).toBe('REFUND_NOT_MISSED');
    expect(r.miss({ now: new Date('2027-01-08T17:00:00Z') })).toBe(true);
    expect(r.miss({ now: new Date('2027-01-08T18:00:00Z') })).toBe(false);
    expect(r.pullEvents()).toMatchObject([{ type: 'RefundRequestMissed' }]);
    r.paidBySernus({ by: ids.admin, proofMediaId: ids.proof, now: new Date('2027-01-09T03:00:00Z') });
    expect(r.snapshot()).toMatchObject({ status: 'sernus_paid', paidBy: ids.admin });
    expect(r.pullEvents()).toMatchObject([{ type: 'RefundRequestPaid', payload: { byProvider: false, amount: 150_000 } }]);
    expect(code(() => r.record({ by: ids.owner, role: 'owner', proofMediaId: ids.proof, now }))).toBe('REFUND_DONE');
  });

  it('reminders only while requested', () => {
    const r = requested();
    r.pullEvents();
    expect(r.remind({ n: 1, now })).toBe(true);
    expect(r.pullEvents()).toMatchObject([{ type: 'RefundRequestReminderDue', payload: { n: 1 } }]);
    r.record({ by: ids.owner, role: 'owner', proofMediaId: ids.proof, now });
    expect(r.remind({ n: 2, now })).toBe(false);
  });
});
