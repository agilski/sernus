import { describe, expect, it } from 'vitest';
import type { WarrantyRequest } from '@sernus/contracts';
import { Warranty } from './warranty.js';

const now = new Date('2026-12-28T03:00:00Z');
const later = new Date('2026-12-28T04:00:00Z');
const ids = {
  warranty: '0193a1b2-0000-7000-8000-000000000001',
  org: '0193a1b2-0000-7000-8000-0000000000a1',
  cleaning: '0193a1b2-0000-7000-8000-0000000000c1',
  install: '0193a1b2-0000-7000-8000-0000000000c2',
  other: '0193a1b2-0000-7000-8000-0000000000c9',
};
const own = new Set([ids.cleaning, ids.install]);
const freon: WarrantyRequest = { title: '1-year freon warranty', covered: 'Freon leaks after a refill', length: { value: 1, unit: 'years' }, serviceIds: [ids.cleaning] };
const create = (input: WarrantyRequest = freon) => Warranty.create({ id: ids.warranty, orgId: ids.org, input, ownServiceIds: own, now });

describe('Warranty', () => {
  it('is created at version 1 with its details', () => {
    expect(create().snapshot()).toEqual({ id: ids.warranty, orgId: ids.org, ...freon, version: 1, createdAt: now, updatedAt: now });
  });

  it('covers only the business’s own services', () => {
    expect(() => create({ ...freon, serviceIds: [ids.cleaning, ids.other] })).toThrow(expect.objectContaining({ code: 'WARRANTY_SERVICE_UNKNOWN', details: { serviceIds: [ids.other] } }));
  });

  it('an edit replaces the details and bumps the version', () => {
    const warranty = create();
    const edited = { ...freon, length: { value: 2, unit: 'years' as const }, serviceIds: [ids.cleaning, ids.install] };
    expect(warranty.edit({ input: edited, seenVersion: 1, ownServiceIds: own, now: later })).toBe(true);
    expect(warranty.snapshot()).toMatchObject({ ...edited, version: 2, createdAt: now, updatedAt: later });
  });

  it('the same details change nothing (services in any order)', () => {
    const warranty = Warranty.restore({ ...create().snapshot(), serviceIds: [ids.cleaning, ids.install] });
    expect(warranty.edit({ input: { ...freon, serviceIds: [ids.install, ids.cleaning] }, seenVersion: 1, ownServiceIds: own, now: later })).toBe(false);
    expect(warranty.snapshot()).toMatchObject({ version: 1, updatedAt: now });
  });

  it('an edit from an old screen is a conflict', () => {
    expect(() => create().edit({ input: { ...freon, title: 'New' }, seenVersion: 2, ownServiceIds: own, now: later })).toThrow(expect.objectContaining({ name: 'ConflictError' }));
  });

  it('an edit keeps covering a service deleted since (it simply drops off) but can’t add another business’s', () => {
    const warranty = Warranty.restore({ ...create().snapshot(), serviceIds: [ids.cleaning] });
    expect(() => warranty.edit({ input: { ...freon, serviceIds: [ids.other] }, seenVersion: 1, ownServiceIds: own, now: later })).toThrow(
      expect.objectContaining({ code: 'WARRANTY_SERVICE_UNKNOWN' }),
    );
  });
});
