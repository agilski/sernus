import { describe, expect, it } from 'vitest';
import { ListingRequest, ProviderListing } from './listings.js';

const standard = {
  serviceType: 'standard',
  title: '  AC cleaning ',
  price: 150000,
  duration: { kind: 'hours', hours: 2 },
  maxQuantity: 10,
};
const quote = {
  serviceType: 'quote',
  title: 'New building AC setup',
  description: 'Supply and install split or cassette units for new buildings.',
  priceFrom: 5000000,
  minimumNoticeDays: 7,
  duration: { kind: 'full_day' },
  deposit: { percent: 30, refundTerms: 'Refunded in full if cancelled at least 7 days before the start.' },
};

describe('Standard service', () => {
  it('has a price in whole Rupiah, hours per booking and a quantity limit (1 = no quantity)', () => {
    expect(ListingRequest.parse(standard)).toEqual({ ...standard, title: 'AC cleaning', description: null });
    expect(ListingRequest.parse({ ...standard, maxQuantity: 1 })).toMatchObject({ maxQuantity: 1 });
  });

  it('refuses a missing or fractional price, 0 or 13 hours, and more than 50 units', () => {
    const { price: _, ...noPrice } = standard;
    expect(ListingRequest.safeParse(noPrice).success).toBe(false);
    expect(ListingRequest.safeParse({ ...standard, price: 1500.5 }).success).toBe(false);
    expect(ListingRequest.safeParse({ ...standard, price: 0 }).success).toBe(false);
    expect(ListingRequest.safeParse({ ...standard, price: 1_000_000_001 }).success).toBe(false);
    expect(ListingRequest.safeParse({ ...standard, duration: { kind: 'hours', hours: 0 } }).success).toBe(false);
    expect(ListingRequest.safeParse({ ...standard, duration: { kind: 'hours', hours: 13 } }).success).toBe(false);
    expect(ListingRequest.safeParse({ ...standard, maxQuantity: 51 }).success).toBe(false);
  });
});

describe('Service by quote', () => {
  it('has an optional starting price, a minimum notice and an optional deposit with refund terms', () => {
    expect(ListingRequest.parse(quote)).toEqual(quote);
    expect(ListingRequest.parse({ ...quote, priceFrom: null, deposit: null })).toMatchObject({ priceFrom: null, deposit: null });
  });

  it('a deposit is 10 to 50 percent and needs refund terms', () => {
    expect(ListingRequest.safeParse({ ...quote, deposit: { percent: 5, refundTerms: quote.deposit.refundTerms } }).success).toBe(false);
    expect(ListingRequest.safeParse({ ...quote, deposit: { percent: 60, refundTerms: quote.deposit.refundTerms } }).success).toBe(false);
    expect(ListingRequest.safeParse({ ...quote, deposit: { percent: 30, refundTerms: '' } }).success).toBe(false);
  });

  it('notice is 0 to 90 days', () => {
    expect(ListingRequest.safeParse({ ...quote, minimumNoticeDays: 91 }).success).toBe(false);
  });
});

describe('ProviderListing', () => {
  it('is either type with an id and a status', () => {
    const id = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
    const view = { id, status: 'active', ...ListingRequest.parse(standard), updatedAt: '2026-12-11T03:00:00.000Z' };
    expect(ProviderListing.parse(view)).toEqual(view);
  });
});
