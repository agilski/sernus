import { aQuoteAt, aQuoteRequest, aSentQuote } from './test-bookings';
import { canCancelBooked, quoteDays, quoteStateOf } from './quote-detail';

describe('quoteStateOf: which C06 state a quote is in', () => {
  it('a request waiting for its quote, then a quote to review', () => {
    expect(quoteStateOf(aQuoteRequest())).toBe('requested');
    expect(quoteStateOf(aSentQuote())).toBe('received');
  });

  it('an unanswered quote expired', () => {
    expect(quoteStateOf(aSentQuote({ status: 'expired' }))).toBe('expired');
  });

  it('the provider declined the request, or sent nothing in time', () => {
    const at = '2026-11-20T03:00:00.000Z';
    const by = { kind: 'member' as const, name: 'Budi', role: 'admin' as const };
    expect(quoteStateOf(aQuoteRequest({ status: 'cancelled', cancellation: { kind: 'declined', at, by, reasonCode: null, reason: 'Outside our service area', photoMediaId: null } }))).toBe('declined');
    const system = { kind: 'system' as const, name: null, role: null };
    expect(quoteStateOf(aQuoteRequest({ status: 'cancelled', cancellation: { kind: 'auto_cancelled', at, by: system, reasonCode: null, reason: null, photoMediaId: null } }))).toBe('noResponse');
  });

  it('from the deposit to Completed: one state per step, and the deposit under review while its proof waits', () => {
    const deposit = { amount: 15_750_000, balance: 36_750_000, dueBy: '2026-11-22T11:00:00.000Z', proofWaiting: false, paidAt: null };
    expect(quoteStateOf(aSentQuote({ status: 'deposit_due', deposit }))).toBe('deposit');
    expect(quoteStateOf(aSentQuote({ status: 'deposit_due', deposit: { ...deposit, dueBy: null, proofWaiting: true } }))).toBe('depositReview');
    expect(quoteStateOf(aSentQuote({ status: 'booked' }))).toBe('booked');
    expect(quoteStateOf(aSentQuote({ status: 'on_progress' }))).toBe('onProgress');
    expect(quoteStateOf(aSentQuote({ status: 'finished' }))).toBe('finished');
    expect(quoteStateOf(aSentQuote({ status: 'completed' }))).toBe('completed');
  });

  it('every other cancellation: refunds, the deposit not paid, cancelled by either side or by Sernus', () => {
    const at = '2026-11-20T03:00:00.000Z';
    const system = { kind: 'system' as const, name: null, role: null };
    expect(quoteStateOf(aSentQuote({ status: 'cancelled', cancellation: { kind: 'auto_cancelled', at, by: system, reasonCode: null, reason: null, photoMediaId: null } }))).toBe('cancelled');
    const customer = { kind: 'customer' as const, name: 'Tara', role: null };
    expect(quoteStateOf(aSentQuote({ status: 'cancelled', cancellation: { kind: 'by_customer', at, by: customer, reasonCode: 'changed_plans', reason: null, photoMediaId: null } }))).toBe('cancelled');
    expect(quoteStateOf(aSentQuote({ status: 'cancelled', cancellation: null }))).toBe('cancelled');
  });
});

describe('quoteDays: the quote’s own days', () => {
  it('days in a row at the same times: the range, then the times', () => {
    expect(
      quoteDays(
        [
          { date: '2026-12-06', start: '08:00', end: '17:00' },
          { date: '2026-12-07', start: '08:00', end: '17:00' },
        ],
        'en',
      ),
    ).toEqual(['Sun 6 - Mon 7 Dec 2026', '08:00 - 17:00']);
  });

  it('one day: the day and its times', () => {
    expect(quoteDays([{ date: '2026-12-06', start: '09:00', end: '12:30' }], 'en')).toEqual(['Sun 6 Dec 2026', '09:00 - 12:30']);
  });

  it('times that differ, or a gap between days: one line per day', () => {
    expect(
      quoteDays(
        [
          { date: '2026-12-06', start: '08:00', end: '17:00' },
          { date: '2026-12-07', start: '08:00', end: '12:00' },
        ],
        'en',
      ),
    ).toEqual(['Sun 6 Dec 2026, 08:00 - 17:00', 'Mon 7 Dec 2026, 08:00 - 12:00']);
    expect(
      quoteDays(
        [
          { date: '2026-12-06', start: '08:00', end: '17:00' },
          { date: '2026-12-08', start: '08:00', end: '17:00' },
        ],
        'en',
      ),
    ).toEqual(['Sun 6 Dec 2026, 08:00 - 17:00', 'Tue 8 Dec 2026, 08:00 - 17:00']);
  });
});

describe('canCancelBooked: Booked without a deposit can be cancelled until 2 hours before the first day', () => {
  const start = '2026-12-04T17:00:00.000Z';
  const noDeposit = aQuoteAt('booked', { deposit: null, startsAt: start });
  it('open until 2 hours before, closed from then on', () => {
    expect(canCancelBooked(noDeposit, Date.parse('2026-12-04T14:59:59.999Z'))).toBe(true);
    expect(canCancelBooked(noDeposit, Date.parse('2026-12-04T15:00:00.000Z'))).toBe(false);
  });
  it('never after a deposit: the provider decides', () => {
    expect(canCancelBooked(aQuoteAt('booked', { startsAt: start }), Date.parse('2026-11-20T03:00:00.000Z'))).toBe(false);
  });
});
