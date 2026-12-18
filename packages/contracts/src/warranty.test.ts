import { describe, expect, it } from 'vitest';
import {
  EditWarrantyRequest,
  InvoiceWarranty,
  MAX_WARRANTIES,
  ProviderWarranty,
  PublicWarranty,
  WARRANTY_COVERED_MAX,
  WARRANTY_TITLE_MAX,
  WarrantyLength,
  WarrantyRequest,
  warrantyEndsOn,
} from './warranty.js';

const ID = '0190a000-0000-7000-8000-0000000000b1';
const ID2 = '0190a000-0000-7000-8000-0000000000b2';
const AT = '2026-12-18T03:00:00.000Z';

const body = { title: '1-year freon warranty', covered: 'Freon leaks after a refill', length: { value: 1, unit: 'years' }, serviceIds: [ID] };

describe('warranty limits', () => {
  it('caps the title, the cover text and the count', () => {
    expect([WARRANTY_TITLE_MAX, WARRANTY_COVERED_MAX, MAX_WARRANTIES]).toEqual([60, 120, 20]);
  });
});

describe('WarrantyLength', () => {
  it.each([
    ['days', 3650],
    ['months', 120],
    ['years', 10],
  ] as const)('allows 1 to the most %s (up to 10 years)', (unit, most) => {
    expect(WarrantyLength.safeParse({ value: 1, unit }).success).toBe(true);
    expect(WarrantyLength.safeParse({ value: most, unit }).success).toBe(true);
    expect(WarrantyLength.safeParse({ value: most + 1, unit }).success).toBe(false);
    expect(WarrantyLength.safeParse({ value: 0, unit }).success).toBe(false);
  });

  it('takes whole numbers in days, months or years only', () => {
    expect(WarrantyLength.safeParse({ value: 1.5, unit: 'months' }).success).toBe(false);
    expect(WarrantyLength.safeParse({ value: 2, unit: 'weeks' }).success).toBe(false);
  });
});

describe('WarrantyRequest', () => {
  it('trims the texts and drops repeated services', () => {
    expect(WarrantyRequest.parse({ ...body, title: '  1-year freon warranty ', serviceIds: [ID, ID2, ID] })).toEqual({ ...body, serviceIds: [ID, ID2] });
  });

  it('needs a title, what is covered and at least one service', () => {
    expect(WarrantyRequest.safeParse({ ...body, title: ' ' }).success).toBe(false);
    expect(WarrantyRequest.safeParse({ ...body, covered: '' }).success).toBe(false);
    expect(WarrantyRequest.safeParse({ ...body, serviceIds: [] }).success).toBe(false);
  });

  it('refuses texts past their limits and unknown fields', () => {
    expect(WarrantyRequest.safeParse({ ...body, title: 'x'.repeat(61) }).success).toBe(false);
    expect(WarrantyRequest.safeParse({ ...body, covered: 'x'.repeat(121) }).success).toBe(false);
    expect(WarrantyRequest.safeParse({ ...body, notCovered: 'Damage' }).success).toBe(false);
  });

  it('edits send the version they saw', () => {
    expect(EditWarrantyRequest.parse({ ...body, version: 3 }).version).toBe(3);
    expect(EditWarrantyRequest.safeParse(body).success).toBe(false);
  });
});

describe('warrantyEndsOn', () => {
  it('adds the length to the day the job finished', () => {
    expect(warrantyEndsOn('2026-12-14', { value: 90, unit: 'days' })).toBe('2027-03-14');
    expect(warrantyEndsOn('2026-12-14', { value: 6, unit: 'months' })).toBe('2027-06-14');
    expect(warrantyEndsOn('2026-12-14', { value: 1, unit: 'years' })).toBe('2027-12-14');
  });

  it('keeps to the last day of a shorter month', () => {
    expect(warrantyEndsOn('2027-01-31', { value: 1, unit: 'months' })).toBe('2027-02-28');
    expect(warrantyEndsOn('2028-01-31', { value: 1, unit: 'months' })).toBe('2028-02-29');
    expect(warrantyEndsOn('2028-02-29', { value: 1, unit: 'years' })).toBe('2029-02-28');
  });
});

describe('views', () => {
  const services = [{ id: ID, title: 'AC cleaning' }];
  const length = { value: 1, unit: 'years' as const };

  it('the team sees each warranty with its services and version', () => {
    expect(ProviderWarranty.parse({ id: ID, title: 't', covered: 'c', length, services, version: 1, updatedAt: AT }).services).toEqual(services);
  });

  it('customers see the warranty and the active services it covers', () => {
    expect(PublicWarranty.parse({ id: ID, title: 't', covered: 'c', length, services }).length).toEqual(length);
  });

  it('the invoice shows the copy kept at sending, with its end date', () => {
    expect(InvoiceWarranty.parse({ title: 't', covered: 'c', length, serviceTitle: 'AC cleaning', endsOn: '2027-12-14' }).endsOn).toBe('2027-12-14');
    expect(InvoiceWarranty.safeParse({ title: 't', covered: 'c', length, serviceTitle: 'AC cleaning', endsOn: '14 Dec 2027' }).success).toBe(false);
  });
});
