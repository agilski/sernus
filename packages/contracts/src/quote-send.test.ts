import { describe, expect, it } from 'vitest';
import { QUOTE_DEPOSIT_PERCENTS, QUOTE_EXPIRY_DEFAULT_DAYS, QUOTE_TERMS_MAX, QuoteView, SaveQuoteTermsRequest, SendQuoteRequest, depositAmount } from './quote.js';

const line = { description: 'Install 12 split units', qty: 12, unitPrice: 750_000 };
const day = (date: string, start = '08:00', end = '17:00') => ({ date, start, end });
const send = {
  version: 0,
  lines: [line],
  schedule: [day('2027-01-10'), day('2027-01-09')],
  deposit: { percent: 30 },
  terms: { template: 'standard', body: 'Full refund until 7 days before the first day.' },
  expiresAt: '2027-01-05T10:00:00.000Z',
};

describe('quote rules (decided 2026-12-30)', () => {
  it('deposit 10–50 % in steps of 10; terms up to 2000; expiry 3 days by default', () => {
    expect(QUOTE_DEPOSIT_PERCENTS).toEqual([10, 20, 30, 40, 50]);
    expect(QUOTE_TERMS_MAX).toBe(2000);
    expect(QUOTE_EXPIRY_DEFAULT_DAYS).toBe(3);
  });

  it('the deposit is a share of the total rounded up to Rp 1.000, never more than the total', () => {
    expect(depositAmount(9_005_000, 30)).toBe(2_702_000); // 2.701.500 → 2.702.000
    expect(depositAmount(10_000_000, 10)).toBe(1_000_000);
    expect(depositAmount(1_500, 50)).toBe(1_000);
    expect(depositAmount(500, 50)).toBe(500);
  });
});

describe('SendQuoteRequest', () => {
  it('takes lines, the days in date order, a deposit or none, terms and the expiry', () => {
    const parsed = SendQuoteRequest.parse(send);
    expect(parsed.schedule.map((d) => d.date)).toEqual(['2027-01-09', '2027-01-10']);
    expect(parsed).toMatchObject({ deposit: { percent: 30 }, saveTerms: false });
    expect(SendQuoteRequest.parse({ ...send, deposit: null }).deposit).toBeNull();
    expect(SendQuoteRequest.parse({ ...send, deposit: undefined }).deposit).toBeNull();
  });

  it('refuses a missing or blank term, a deposit off the steps, a day ending before it starts, the same day twice and more than 14 days', () => {
    expect(SendQuoteRequest.safeParse({ ...send, terms: undefined }).success).toBe(false);
    expect(SendQuoteRequest.safeParse({ ...send, terms: { template: 'custom', body: '   ' } }).success).toBe(false);
    expect(SendQuoteRequest.safeParse({ ...send, terms: { template: 'custom', body: 'x'.repeat(2001) } }).success).toBe(false);
    expect(SendQuoteRequest.safeParse({ ...send, deposit: { percent: 25 } }).success).toBe(false);
    expect(SendQuoteRequest.safeParse({ ...send, schedule: [day('2027-01-09', '17:00', '08:00')] }).success).toBe(false);
    expect(SendQuoteRequest.safeParse({ ...send, schedule: [day('2027-01-09'), day('2027-01-09', '18:00', '20:00')] }).success).toBe(false);
    const many = Array.from({ length: 15 }, (_, i) => day(`2027-02-${String(i + 1).padStart(2, '0')}`));
    expect(SendQuoteRequest.safeParse({ ...send, schedule: many }).success).toBe(false);
    expect(SendQuoteRequest.safeParse({ ...send, lines: [] }).success).toBe(false);
  });
});

describe('views', () => {
  it('QuoteView: the latest revision with its money worked out', () => {
    const view = {
      revision: 2,
      lines: [{ ...line, amount: 9_000_000 }],
      subtotal: 9_000_000,
      adminFee: 5_000,
      adminFeeWaived: false,
      adminFeeCharged: 5_000,
      total: 9_005_000,
      deposit: { percent: 30, amount: 2_702_000 },
      schedule: [day('2027-01-09')],
      terms: { template: 'standard', body: 'Full refund until 7 days before.' },
      expiresAt: '2027-01-05T10:00:00.000Z',
      sentAt: '2027-01-02T10:00:00.000Z',
    };
    expect(QuoteView.parse(view)).toEqual(view);
  });

  it('SaveQuoteTermsRequest: one saved text, trimmed', () => {
    expect(SaveQuoteTermsRequest.parse({ body: ' Our terms ' })).toEqual({ body: 'Our terms' });
    expect(SaveQuoteTermsRequest.safeParse({ body: '' }).success).toBe(false);
  });
});
