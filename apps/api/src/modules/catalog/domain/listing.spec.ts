import { describe, expect, it } from 'vitest';
import type { ListingRequest } from '@sernus/contracts';
import { Listing } from './listing.js';

const now = new Date('2026-12-11T03:00:00Z');
const later = new Date('2026-12-11T04:00:00Z');
const ids = { listing: '0193a1b2-0000-7000-8000-000000000001', org: '0193a1b2-0000-7000-8000-0000000000a1' };
const standard: ListingRequest = { serviceType: 'standard', title: 'AC cleaning', description: null, price: 150000, duration: { kind: 'hours', hours: 2 }, maxQuantity: 10 };
const quote: ListingRequest = {
  serviceType: 'quote',
  title: 'New building AC setup',
  description: null,
  priceFrom: null,
  minimumNoticeDays: 7,
  duration: { kind: 'full_day' },
  deposit: null,
};
const both = ['standard', 'quote'] as const;
const create = (input: ListingRequest = standard, allowed: readonly ('standard' | 'quote')[] = both) =>
  Listing.create({ id: ids.listing, orgId: ids.org, input, allowedTypes: allowed, now });

describe('Listing', () => {
  it('is created active and says so (ListingChanged)', () => {
    const listing = create();
    expect(listing).toMatchObject({ id: ids.listing, orgId: ids.org, status: 'active', details: standard, updatedAt: now, deletedAt: null });
    expect(listing.pullEvents()).toEqual([{ type: 'ListingChanged', occurredAt: now, payload: { listingId: ids.listing, orgId: ids.org, change: 'created' } }]);
  });

  it('only offers the types its category allows', () => {
    expect(() => create(quote, ['standard'])).toThrow(expect.objectContaining({ code: 'SERVICE_TYPE_NOT_ALLOWED' }));
  });

  it('an edit keeps the type; a new price is for new bookings only (the event says the price changed)', () => {
    const listing = create();
    listing.pullEvents();
    listing.update({ ...standard, price: 175000 }, both, later);
    expect(listing.details).toMatchObject({ price: 175000 });
    expect(listing.pullEvents()).toEqual([
      { type: 'ListingChanged', occurredAt: later, payload: { listingId: ids.listing, orgId: ids.org, change: 'updated', priceChanged: true } },
    ]);
    expect(() => listing.update(quote, both, later)).toThrow(expect.objectContaining({ code: 'SERVICE_TYPE_LOCKED' }));
  });

  it('pauses and resumes; doing it twice changes nothing', () => {
    const listing = create();
    listing.pullEvents();
    listing.pause(later);
    listing.pause(later);
    expect(listing.status).toBe('paused');
    expect(listing.pullEvents().map((e) => (e.payload as { change: string }).change)).toEqual(['paused']);
    listing.resume(later);
    expect(listing.status).toBe('active');
  });

  it('a deleted service is gone for good', () => {
    const listing = create();
    listing.remove(later);
    expect(listing.deletedAt).toEqual(later);
    expect(() => listing.pause(later)).toThrow(expect.objectContaining({ name: 'NotFoundError' }));
  });
});
