import { describe, expect, it } from 'vitest';
import { RuleViolationError } from '../../../shared/domain/errors.js';
import { Area } from './area.js';

const id = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';

const area = (over: Partial<Parameters<typeof Area.restore>[0]> = {}) =>
  Area.restore({ id, slug: 'depok', name: { en: 'Depok' }, status: 'coming_soon', hidden: false, sortOrder: 2, boundaryLoaded: true, version: 3, ...over });

const code = (fn: () => void) => {
  try {
    fn();
  } catch (error) {
    if (error instanceof RuleViolationError) return error.code;
    throw error;
  }
  return null;
};

describe('Area in S01 (13.3)', () => {
  it('keeps its version and whether its boundary is loaded; old rows default to 0 and not loaded', () => {
    expect([area().version, area().boundaryLoaded]).toEqual([3, true]);
    const old = Area.restore({ id, slug: 'depok', name: { en: 'Depok' }, status: 'coming_soon', hidden: false, sortOrder: 2 });
    expect([old.version, old.boundaryLoaded]).toEqual([0, false]);
  });

  it('is renamed; an English name is required', () => {
    const a = area();
    a.rename({ en: 'Kota Depok', id: 'Kota Depok' });
    expect(a.name).toEqual({ en: 'Kota Depok', id: 'Kota Depok' });
    expect(code(() => a.rename({ id: 'Depok' } as never))).toBe('AREA_NAME_INVALID');
    expect(code(() => a.rename({ en: '' }))).toBe('AREA_NAME_INVALID');
  });

  it('is hidden: no longer offered, but a hidden live area still is not "served" for new picks', () => {
    const a = area({ status: 'live' });
    a.hide();
    expect([a.isVisible, a.isServed, a.hidden]).toEqual([false, false, true]);
    expect(code(() => a.hide())).toBe('AREA_ALREADY_HIDDEN');
  });

  it('is shown again', () => {
    const a = area({ hidden: true, status: 'live' });
    a.show();
    expect([a.isVisible, a.isServed, a.hidden]).toEqual([true, true, false]);
    expect(code(() => a.show())).toBe('AREA_NOT_HIDDEN');
  });

  it('goes live only once its boundary is loaded', () => {
    const a = area();
    a.goLive();
    expect([a.status, a.isServed]).toEqual(['live', true]);
    expect(code(() => a.goLive())).toBe('AREA_ALREADY_LIVE');
    expect(code(() => area({ boundaryLoaded: false }).goLive())).toBe('AREA_BOUNDARY_MISSING');
  });

  it('moves to a new place in the list', () => {
    const a = area();
    a.moveTo(7);
    expect(a.sortOrder).toBe(7);
  });
});
