import { describe, expect, it } from 'vitest';
import {
  AdminCategory,
  AdminCategoryOrderRequest,
  AdminCategoryVersionRequest,
  AdminCreateCategoryRequest,
  AdminUpdateCategoryRequest,
} from './admin-catalog.js';
import { Category } from './catalog.js';

const ID = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b';
const ID2 = '0193a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5c';
const rules = {
  workWord: 'session',
  doerTitle: 'therapist',
  evidencePhotosRequired: false,
  briefFields: [{ key: 'guests', type: 'number', label: { en: 'Guests' }, required: true, min: 1 }],
  durationPreset: 'hours',
  serviceTypes: ['standard'],
};

describe('categories in S01 (13.3)', () => {
  it('the public list says which categories are hidden (businesses in one still need its words)', () => {
    const c = { id: ID, slug: 'spa', name: { en: 'Spa' }, ...rules, hidden: true };
    expect(Category.parse(c)).toEqual(c);
    expect(Category.safeParse({ ...c, hidden: undefined }).success).toBe(false);
  });

  it('the admin view adds the version and how many businesses use it', () => {
    const c = { id: ID, slug: 'spa', name: { en: 'Spa' }, ...rules, hidden: false, version: 3, businesses: 2 };
    expect(AdminCategory.parse(c)).toEqual(c);
  });

  it('a new category takes a slug and a name (it starts with the AC rules)', () => {
    expect(AdminCreateCategoryRequest.parse({ slug: 'pest_control', name: { en: 'Pest control' } })).toEqual({ slug: 'pest_control', name: { en: 'Pest control' } });
    expect(AdminCreateCategoryRequest.safeParse({ slug: 'Pest', name: { en: 'Pest' } }).success).toBe(false);
    expect(AdminCreateCategoryRequest.safeParse({ slug: 'pest', name: { en: 'Pest' }, workWord: 'job' }).success).toBe(false);
  });

  it('an edit sends the name and every rule with the version it saw; the questions in their order', () => {
    const edit = { version: 2, name: { en: 'Spa', id: 'Spa' }, ...rules };
    expect(AdminUpdateCategoryRequest.parse(edit)).toEqual(edit);
    expect(AdminUpdateCategoryRequest.safeParse({ ...edit, version: undefined }).success).toBe(false);
    expect(AdminUpdateCategoryRequest.safeParse({ ...edit, serviceTypes: [] }).success).toBe(false);
    const twice = [rules.briefFields[0], rules.briefFields[0]];
    expect(AdminUpdateCategoryRequest.safeParse({ ...edit, briefFields: twice }).success).toBe(false);
    expect(AdminUpdateCategoryRequest.safeParse({ ...edit, slug: 'other' }).success).toBe(false);
  });

  it('a new order lists every category once', () => {
    expect(AdminCategoryOrderRequest.parse({ ids: [ID2, ID] })).toEqual({ ids: [ID2, ID] });
    expect(AdminCategoryOrderRequest.safeParse({ ids: [ID, ID] }).success).toBe(false);
    expect(AdminCategoryOrderRequest.safeParse({ ids: [] }).success).toBe(false);
  });

  it('hide, show and delete name the version they saw', () => {
    expect(AdminCategoryVersionRequest.parse({ version: 0 })).toEqual({ version: 0 });
    expect(AdminCategoryVersionRequest.safeParse({}).success).toBe(false);
  });
});
