import { Area } from '../domain/area.js';
import { Category, LAUNCH_CATEGORY_RULES } from '../domain/category.js';
import { InMemoryListings } from '../../../../test/fakes/catalog.fakes.js';
import { CatalogLookup } from './catalog-lookup.js';
import { ListAreasUseCase, ListCategoriesUseCase } from './list-catalog.use-case.js';
import type { AreaRepository, CategoryRepository } from './ports/catalog.repository.js';

const ids = ['0193a1b2-0000-7000-8000-000000000001', '0193a1b2-0000-7000-8000-000000000002', '0193a1b2-0000-7000-8000-000000000003'];

describe('List categories (public)', () => {
  it('lists every category with its rules, in sort order', async () => {
    const categories: CategoryRepository = {
      list: async () => [
        Category.restore({ id: ids[1]!, slug: 'massage', name: { en: 'Massage' }, sortOrder: 3, rules: LAUNCH_CATEGORY_RULES.massage }),
        Category.restore({ id: ids[0]!, slug: 'ac', name: { en: 'AC' }, sortOrder: 1, rules: LAUNCH_CATEGORY_RULES.ac, hidden: true }),
      ],
    };
    // A hidden one stays in the list, flagged: businesses already in it still need its words.
    expect(await new ListCategoriesUseCase(categories).execute()).toEqual([
      { id: ids[0], slug: 'ac', name: { en: 'AC' }, ...LAUNCH_CATEGORY_RULES.ac, hidden: true },
      { id: ids[1], slug: 'massage', name: { en: 'Massage' }, ...LAUNCH_CATEGORY_RULES.massage, hidden: false },
    ]);
  });
});

describe('List areas (public)', () => {
  it('lists visible areas in sort order and leaves hidden ones out', async () => {
    const areas: AreaRepository = {
      areaAt: async () => null,
      list: async () => [
        Area.restore({ id: ids[2]!, slug: 'depok', name: { en: 'Depok' }, status: 'coming_soon', hidden: false, sortOrder: 4 }),
        Area.restore({ id: ids[1]!, slug: 'bogor', name: { en: 'Bogor' }, status: 'coming_soon', hidden: true, sortOrder: 3 }),
        Area.restore({ id: ids[0]!, slug: 'bekasi', name: { en: 'Bekasi' }, status: 'live', hidden: false, sortOrder: 1 }),
      ],
    };
    expect(await new ListAreasUseCase(areas).execute()).toEqual([
      { id: ids[0], slug: 'bekasi', name: { en: 'Bekasi' }, status: 'live' },
      { id: ids[2], slug: 'depok', name: { en: 'Depok' }, status: 'coming_soon' },
    ]);
  });
});

describe('Catalog lookup (for other modules)', () => {
  const categories: CategoryRepository = {
    list: async () => [Category.restore({ id: ids[0]!, slug: 'other', name: { en: 'Other' }, sortOrder: 1000, rules: LAUNCH_CATEGORY_RULES.other })],
  };
  const areas: AreaRepository = {
    areaAt: async () => null,
    list: async () => [
      Area.restore({ id: ids[0]!, slug: 'bekasi', name: { en: 'Bekasi' }, status: 'live', hidden: false, sortOrder: 1 }),
      Area.restore({ id: ids[1]!, slug: 'jakarta', name: { en: 'Jakarta' }, status: 'coming_soon', hidden: false, sortOrder: 2 }),
      Area.restore({ id: ids[2]!, slug: 'depok', name: { en: 'Depok' }, status: 'live', hidden: true, sortOrder: 3 }),
    ],
  };
  const lookup = new CatalogLookup(categories, areas, new InMemoryListings());

  it('finds a category by id, with its slug and whether it is hidden', async () => {
    expect(await lookup.category(ids[0]!)).toEqual({ id: ids[0], slug: 'other', hidden: false });
    expect(await lookup.category(ids[1]!)).toBeNull();
  });

  it('tells whether a category needs work evidence photos; an unknown one does (the AC rules)', async () => {
    const massage = new CatalogLookup({ list: async () => [Category.restore({ id: ids[0]!, slug: 'massage', name: { en: 'Massage' }, sortOrder: 3, rules: LAUNCH_CATEGORY_RULES.massage })] }, areas, new InMemoryListings());
    expect(await massage.evidencePhotosRequired(ids[0]!)).toBe(false);
    expect(await lookup.evidencePhotosRequired(ids[0]!)).toBe(true);
    expect(await lookup.evidencePhotosRequired(ids[1]!)).toBe(true);
  });

  it('names the areas Sernus hid, for the customer city filter (13.3)', async () => {
    expect(await lookup.hiddenAreas([ids[0]!, ids[1]!, ids[2]!, '0193a1b2-0000-7000-8000-00000000000f'])).toEqual([ids[2]]);
  });

  it('tells which areas are open to providers: live and not hidden', async () => {
    expect(await lookup.unavailableAreas([ids[0]!, ids[1]!, ids[2]!, '0193a1b2-0000-7000-8000-00000000000f'])).toEqual([
      ids[1],
      ids[2],
      '0193a1b2-0000-7000-8000-00000000000f',
    ]);
    expect(await lookup.unavailableAreas([ids[0]!])).toEqual([]);
  });
});
