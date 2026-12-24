import { describe, expect, it } from 'vitest';
import { Area, BriefFieldDefinition, Category, CategorySlug, LocalizedText, localized } from './catalog.js';

const ac = {
  id: '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b',
  slug: 'ac',
  name: { en: 'AC' },
  workWord: 'job',
  doerTitle: 'technician',
  evidencePhotosRequired: true,
  briefFields: [{ key: 'units', type: 'number', label: { en: 'Number of units' }, required: true, min: 1 }],
  durationPreset: 'hours',
  serviceTypes: ['standard', 'quote'],
  hidden: false,
};

describe('Category', () => {
  it('carries the category rules as codes the apps translate', () => {
    expect(Category.parse(ac)).toEqual(ac);
  });

  it('needs at least one service type and an English name', () => {
    expect(Category.safeParse({ ...ac, serviceTypes: [] }).success).toBe(false);
    expect(Category.safeParse({ ...ac, name: { id: 'AC' } }).success).toBe(false);
  });

  it.each(['ac', 'event_organizer', 'pest_control2'])('takes %s as a slug', (slug) => {
    expect(CategorySlug.safeParse(slug).success).toBe(true);
  });

  it.each(['', 'AC', 'event-organizer', '1st', 'a'.repeat(41)])('refuses %s as a slug', (slug) => {
    expect(CategorySlug.safeParse(slug).success).toBe(false);
  });
});

describe('Brief fields', () => {
  const units = { key: 'units', type: 'number', label: { en: 'Number of units' }, required: true, min: 1 };

  it('a category can ask several questions, or none', () => {
    const rooms = { key: 'rooms', type: 'number', label: { en: 'Rooms' }, required: false };
    const access = { key: 'access_notes', type: 'text', label: { en: 'Access notes' }, required: false };
    expect(Category.parse({ ...ac, briefFields: [units, rooms, access] }).briefFields).toHaveLength(3);
    expect(Category.parse({ ...ac, briefFields: [] }).briefFields).toEqual([]);
  });

  it('refuses two fields with the same key, or more than 10', () => {
    expect(Category.safeParse({ ...ac, briefFields: [units, { ...units, label: { en: 'Units again' } }] }).success).toBe(false);
    const many = Array.from({ length: 11 }, (_, i) => ({ ...units, key: `field_${i}` }));
    expect(Category.safeParse({ ...ac, briefFields: many }).success).toBe(false);
  });

  it('refuses a minimum above the maximum, and limits on a text field', () => {
    expect(BriefFieldDefinition.safeParse({ ...units, min: 10, max: 5 }).success).toBe(false);
    expect(BriefFieldDefinition.safeParse({ key: 'notes', type: 'text', label: { en: 'Notes' }, required: false, min: 1 }).success).toBe(false);
  });
});

describe('Area', () => {
  it('is live or coming soon', () => {
    const bekasi = { id: ac.id, slug: 'bekasi', name: { en: 'Bekasi' }, status: 'live' };
    expect(Area.parse(bekasi)).toEqual(bekasi);
    expect(Area.safeParse({ ...bekasi, status: 'hidden' }).success).toBe(false);
  });
});

describe('localized', () => {
  it('picks the locale, else English', () => {
    const name = LocalizedText.parse({ en: 'Stove', id: 'Kompor' });
    expect(localized(name, 'id')).toBe('Kompor');
    expect(localized({ en: 'Stove' }, 'id')).toBe('Stove');
  });
});
