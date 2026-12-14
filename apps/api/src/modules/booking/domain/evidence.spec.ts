import { describe, expect, it } from 'vitest';
import { RuleViolationError } from '../../../shared/domain/errors.js';
import { checkAddPhoto, checkEditable, finishMissesPhotos } from './evidence.js';

const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return e instanceof RuleViolationError ? e.code : String(e);
  }
  return 'ok';
};
const ids = (n: number) => Array.from({ length: n }, (_, i) => `m${i}`);

describe('work evidence', () => {
  it('is changed only while On progress', () => {
    expect(code(() => checkEditable('on_progress'))).toBe('ok');
    for (const status of ['booked', 'on_the_way', 'finished', 'completed', 'cancelled'] as const) expect(code(() => checkEditable(status))).toBe('EVIDENCE_LOCKED');
  });

  it('takes up to 10 photos; the same photo again is no change', () => {
    expect(checkAddPhoto({ photosRequired: true, photoIds: ids(9) }, 'new')).toBe('add');
    expect(code(() => checkAddPhoto({ photosRequired: true, photoIds: ids(10) }, 'new'))).toBe('TOO_MANY_PHOTOS');
    expect(checkAddPhoto({ photosRequired: true, photoIds: ids(10) }, 'm3')).toBe('already');
  });

  it('takes no photos where the category has them off (Massage)', () => {
    expect(code(() => checkAddPhoto({ photosRequired: false, photoIds: [] }, 'new'))).toBe('PHOTOS_OFF');
  });

  it('finishing needs at least one photo where the category requires them', () => {
    expect(finishMissesPhotos({ photosRequired: true, photoIds: [] })).toBe(true);
    expect(finishMissesPhotos({ photosRequired: true, photoIds: ['m0'] })).toBe(false);
    expect(finishMissesPhotos({ photosRequired: false, photoIds: [] })).toBe(false);
  });
});
