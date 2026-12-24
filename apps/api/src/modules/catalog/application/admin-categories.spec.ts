import { FakeCategoryUsers, InMemoryCategories } from '../../../../test/fakes/catalog.fakes.js';
import { FakeClock } from '../../../../test/fakes/identity.fakes.js';
import { Category, LAUNCH_CATEGORY_RULES } from '../domain/category.js';
import { AdminCategoriesUseCase } from './admin-categories.js';

const T0 = new Date('2026-12-24T03:00:00.000Z');
const ADMIN = '0193b6f2-7c1e-7000-8000-00000000ad01';
const AC = '0193a1b2-0000-7000-8000-000000000001';
const SPA = '0193a1b2-0000-7000-8000-000000000002';
const OTHER = '0193a1b2-0000-7000-8000-000000000099';

const codeOf = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return (e as { code?: string }).code ?? (e as Error).constructor.name;
  }
  throw new Error('expected a refusal');
};

const setup = () => {
  const categories = new InMemoryCategories().add(
    Category.restore({ id: AC, slug: 'ac', name: { en: 'AC' }, sortOrder: 1, rules: LAUNCH_CATEGORY_RULES.ac }),
    Category.restore({ id: SPA, slug: 'spa', name: { en: 'Spa' }, sortOrder: 2, rules: LAUNCH_CATEGORY_RULES.massage, version: 3 }),
    Category.restore({ id: OTHER, slug: 'other', name: { en: 'Other' }, sortOrder: 1000, rules: LAUNCH_CATEGORY_RULES.other }),
  );
  const users = new FakeCategoryUsers();
  users.counts.set(AC, 4);
  const clock = new FakeClock(T0);
  return { categories, users, admin: new AdminCategoriesUseCase(categories, categories, users, clock) };
};

describe('Categories in S01 (13.3)', () => {
  it('lists every category in order, hidden ones too, with its version and how many businesses use it', async () => {
    const t = setup();
    await t.admin.hide(ADMIN, SPA, { version: 3 });
    const list = await t.admin.list();
    expect(list.map((c) => [c.slug, c.hidden, c.version, c.businesses])).toEqual([
      ['ac', false, 0, 4],
      ['spa', true, 4, 0],
      ['other', false, 0, 0],
    ]);
    expect(list[0]).toMatchObject({ name: { en: 'AC' }, ...LAUNCH_CATEGORY_RULES.ac });
  });

  it('adds a category with the AC rules, before Other; a slug in use is refused', async () => {
    const t = setup();
    const added = await t.admin.create(ADMIN, { slug: 'pest_control', name: { en: 'Pest control' } });
    expect(added).toMatchObject({ slug: 'pest_control', hidden: false, version: 0, businesses: 0, ...LAUNCH_CATEGORY_RULES.ac });
    expect((await t.admin.list()).map((c) => c.slug)).toEqual(['ac', 'spa', 'pest_control', 'other']);
    expect(await codeOf(t.admin.create(ADMIN, { slug: 'spa', name: { en: 'Spa 2' } }))).toBe('CATEGORY_SLUG_TAKEN');
    expect(t.categories.audit).toEqual([
      { adminId: ADMIN, action: 'category.created', targetType: 'category', targetId: added.id, details: { slug: 'pest_control' }, at: T0 },
    ]);
  });

  it('edits the name and every rule over the version it saw; a stale copy gets 409 and writes nothing', async () => {
    const t = setup();
    const rules = { ...LAUNCH_CATEGORY_RULES.event_organizer, serviceTypes: ['quote' as const] };
    const edited = await t.admin.update(ADMIN, SPA, { version: 3, name: { en: 'Spa & wellness' }, ...rules });
    expect(edited).toMatchObject({ name: { en: 'Spa & wellness' }, version: 4, ...rules });
    expect(await codeOf(t.admin.update(ADMIN, SPA, { version: 3, name: { en: 'Late' }, ...rules }))).toBe('CONFLICT');
    expect((await t.categories.get(SPA))!.name).toEqual({ en: 'Spa & wellness' });
    expect(t.categories.audit.map((a) => [a.action, a.targetId, a.details])).toEqual([['category.updated', SPA, { version: 3 }]]);
  });

  it('hides and shows a category; Other always stays', async () => {
    const t = setup();
    expect((await t.admin.hide(ADMIN, AC, { version: 0 })).hidden).toBe(true);
    expect((await t.admin.show(ADMIN, AC, { version: 1 })).hidden).toBe(false);
    expect(await codeOf(t.admin.hide(ADMIN, OTHER, { version: 0 }))).toBe('CATEGORY_REQUIRED');
    expect(await codeOf(t.admin.hide(ADMIN, AC, { version: 0 }))).toBe('CONFLICT');
    expect(t.categories.audit.map((a) => a.action)).toEqual(['category.hidden', 'category.shown']);
  });

  it('deletes a hidden category nobody uses; one in use, shown, or Other is refused', async () => {
    const t = setup();
    expect(await codeOf(t.admin.delete(ADMIN, SPA, { version: 3 }))).toBe('CATEGORY_NOT_HIDDEN');
    await t.admin.hide(ADMIN, AC, { version: 0 });
    expect(await codeOf(t.admin.delete(ADMIN, AC, { version: 1 }))).toBe('CATEGORY_IN_USE');
    await t.admin.hide(ADMIN, SPA, { version: 3 });
    await t.admin.delete(ADMIN, SPA, { version: 4 });
    expect(await t.categories.get(SPA)).toBeNull();
    expect(await codeOf(t.admin.delete(ADMIN, SPA, { version: 4 }))).toBe('NOT_FOUND');
    expect(t.categories.audit.at(-1)).toMatchObject({ action: 'category.deleted', targetId: SPA, details: { slug: 'spa' } });
  });

  it('puts the categories in a new order (every one once, Other left out: it stays last)', async () => {
    const t = setup();
    const list = await t.admin.reorder(ADMIN, { ids: [SPA, AC] });
    expect(list.map((c) => [c.slug, t.categories.rows.get(c.id)!.sortOrder])).toEqual([['spa', 1], ['ac', 2], ['other', 1000]]);
    expect(await codeOf(t.admin.reorder(ADMIN, { ids: [SPA] }))).toBe('CATEGORY_ORDER_INCOMPLETE');
    expect(await codeOf(t.admin.reorder(ADMIN, { ids: [SPA, AC, OTHER] }))).toBe('CATEGORY_ORDER_INCOMPLETE');
    expect(await codeOf(t.admin.reorder(ADMIN, { ids: [SPA, '0193a1b2-0000-7000-8000-0000000000ff'] }))).toBe('CATEGORY_ORDER_INCOMPLETE');
    expect(t.categories.audit.map((a) => [a.action, a.details])).toEqual([['category.reordered', { count: 2 }]]);
  });

  it('an unknown category is not found', async () => {
    const t = setup();
    expect(await codeOf(t.admin.update(ADMIN, '0193a1b2-0000-7000-8000-0000000000ff', { version: 0, name: { en: 'X' }, ...LAUNCH_CATEGORY_RULES.ac }))).toBe('NOT_FOUND');
  });
});
