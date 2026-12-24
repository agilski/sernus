import { describe, expect, it } from 'vitest';
import { RuleViolationError } from '../../../shared/domain/errors.js';
import { Area } from './area.js';
import { Category, LAUNCH_CATEGORY_RULES } from './category.js';

const id = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';

describe('Category', () => {
  it('starts with the AC rules (product.md → Category rules)', () => {
    const pest = Category.create({ id, slug: 'pest_control', name: { en: 'Pest control' }, sortOrder: 5 });
    expect(pest.rules).toEqual(LAUNCH_CATEGORY_RULES.ac);
    expect(pest.rules).toEqual({
      workWord: 'job',
      doerTitle: 'technician',
      evidencePhotosRequired: true,
      briefFields: [{ key: 'units', type: 'number', label: { en: 'Number of units' }, required: true, min: 1 }],
      durationPreset: 'hours',
      serviceTypes: ['standard', 'quote'],
    });
  });

  it('has the launch values for each launch category', () => {
    expect(LAUNCH_CATEGORY_RULES.stove).toEqual(LAUNCH_CATEGORY_RULES.ac);
    expect(LAUNCH_CATEGORY_RULES.massage).toMatchObject({ workWord: 'session', doerTitle: 'therapist', evidencePhotosRequired: false, briefFields: [] });
    expect(LAUNCH_CATEGORY_RULES.event_organizer).toMatchObject({
      workWord: 'event',
      doerTitle: 'person_in_charge',
      evidencePhotosRequired: true,
      briefFields: [{ key: 'guest_count', type: 'number', label: { en: 'Guest count' }, required: true, min: 1 }],
      durationPreset: 'full_day',
      serviceTypes: ['standard', 'quote'],
    });
  });

  it('refuses a bad slug, no English name, or no service type', () => {
    expect(() => Category.create({ id, slug: 'Pest Control', name: { en: 'Pest control' }, sortOrder: 5 })).toThrow(RuleViolationError);
    expect(() => Category.create({ id, slug: 'pest', name: { en: ' ' }, sortOrder: 5 })).toThrow(RuleViolationError);
    const pest = Category.create({ id, slug: 'pest', name: { en: 'Pest' }, sortOrder: 5 });
    expect(() => pest.changeRules({ ...pest.rules, serviceTypes: [] })).toThrow(RuleViolationError);
  });

  it('takes several brief fields; refuses duplicate keys, more than 10, or min above max', () => {
    const pest = Category.create({ id, slug: 'pest', name: { en: 'Pest' }, sortOrder: 5 });
    const rooms = { key: 'rooms', type: 'number' as const, label: { en: 'Rooms' }, required: true, min: 1, max: 50 };
    const access = { key: 'access_notes', type: 'text' as const, label: { en: 'Access notes' }, required: false };
    pest.changeRules({ ...pest.rules, briefFields: [rooms, access] });
    expect(pest.rules.briefFields.map((f) => f.key)).toEqual(['rooms', 'access_notes']);
    expect(() => pest.changeRules({ ...pest.rules, briefFields: [rooms, { ...rooms }] })).toThrow(RuleViolationError);
    expect(() => pest.changeRules({ ...pest.rules, briefFields: Array.from({ length: 11 }, (_, i) => ({ ...rooms, key: `f_${i}` })) })).toThrow(RuleViolationError);
    expect(() => pest.changeRules({ ...pest.rules, briefFields: [{ ...rooms, min: 9, max: 2 }] })).toThrow(RuleViolationError);
  });

  it('tells whether it allows a service type', () => {
    const massage = Category.restore({ id, slug: 'massage', name: { en: 'Massage' }, sortOrder: 3, rules: { ...LAUNCH_CATEGORY_RULES.massage, serviceTypes: ['standard'] } });
    expect(massage.allows('standard')).toBe(true);
    expect(massage.allows('quote')).toBe(false);
  });
});

describe('Category in S01 (13.3)', () => {
  const pest = () => Category.create({ id, slug: 'pest', name: { en: 'Pest' }, sortOrder: 5 });
  const other = () => Category.restore({ id, slug: 'other', name: { en: 'Other' }, sortOrder: 1000, rules: LAUNCH_CATEGORY_RULES.other });

  it('a new one is shown and at version 0; restored ones keep their state', () => {
    expect([pest().hidden, pest().version]).toEqual([false, 0]);
    const hidden = Category.restore({ id, slug: 'spa', name: { en: 'Spa' }, sortOrder: 2, rules: LAUNCH_CATEGORY_RULES.ac, hidden: true, version: 4 });
    expect([hidden.hidden, hidden.version]).toEqual([true, 4]);
  });

  it('an edit sets the name and every rule; the questions keep the order given', () => {
    const c = pest();
    const rooms = { key: 'rooms', type: 'number' as const, label: { en: 'Rooms' }, required: true };
    const access = { key: 'access', type: 'text' as const, label: { en: 'Access' }, required: false };
    c.edit({ name: { en: 'Pest control', id: 'Pembasmi hama' }, rules: { ...LAUNCH_CATEGORY_RULES.massage, briefFields: [access, rooms] } });
    expect(c.name).toEqual({ en: 'Pest control', id: 'Pembasmi hama' });
    expect(c.rules).toMatchObject({ workWord: 'session', doerTitle: 'therapist', evidencePhotosRequired: false });
    expect(c.rules.briefFields.map((f) => f.key)).toEqual(['access', 'rooms']);
    expect(() => c.edit({ name: { en: '' }, rules: c.rules })).toThrow(RuleViolationError);
  });

  it('hides and shows; Other can never be hidden', () => {
    const c = pest();
    c.hide();
    expect(c.hidden).toBe(true);
    expect(() => c.hide()).toThrow(expect.objectContaining({ code: 'CATEGORY_ALREADY_HIDDEN' }));
    c.show();
    expect(c.hidden).toBe(false);
    expect(() => c.show()).toThrow(expect.objectContaining({ code: 'CATEGORY_NOT_HIDDEN' }));
    expect(() => other().hide()).toThrow(expect.objectContaining({ code: 'CATEGORY_REQUIRED' }));
  });

  it('is deleted only once hidden and with no business in it; never Other', () => {
    const c = pest();
    expect(() => c.assertDeletable(0)).toThrow(expect.objectContaining({ code: 'CATEGORY_NOT_HIDDEN' }));
    c.hide();
    expect(() => c.assertDeletable(2)).toThrow(expect.objectContaining({ code: 'CATEGORY_IN_USE', details: { businesses: 2 } }));
    expect(() => c.assertDeletable(1)).toThrow(expect.objectContaining({ code: 'CATEGORY_IN_USE', details: { businesses: 1 } }));
    expect(() => c.assertDeletable(0)).not.toThrow();
    expect(() => other().assertDeletable(0)).toThrow(expect.objectContaining({ code: 'CATEGORY_REQUIRED' }));
  });

  it('moves to a new place in the list', () => {
    const c = pest();
    c.moveTo(1);
    expect(c.sortOrder).toBe(1);
  });
});

describe('Area', () => {
  it('is visible unless hidden, and selectable only when live', () => {
    const bekasi = Area.restore({ id, slug: 'bekasi', name: { en: 'Bekasi' }, status: 'live', hidden: false, sortOrder: 1 });
    const depok = Area.restore({ id, slug: 'depok', name: { en: 'Depok' }, status: 'coming_soon', hidden: false, sortOrder: 2 });
    expect([bekasi.isVisible, bekasi.isServed]).toEqual([true, true]);
    expect([depok.isVisible, depok.isServed]).toEqual([true, false]);
    bekasi.hide();
    expect([bekasi.isVisible, bekasi.isServed]).toEqual([false, false]);
  });
});
