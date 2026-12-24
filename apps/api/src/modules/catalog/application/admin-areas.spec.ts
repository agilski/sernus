import { FakeCatalogUsers, InMemoryAreas } from '../../../../test/fakes/catalog.fakes.js';
import { FakeClock } from '../../../../test/fakes/identity.fakes.js';
import { Area } from '../domain/area.js';
import { AdminAreasUseCase } from './admin-areas.js';

const T0 = new Date('2026-12-24T03:00:00.000Z');
const ADMIN = '0193b6f2-7c1e-7000-8000-00000000ad01';
const BEKASI = '0193a1b2-0000-7000-8000-0000000000a1';
const DEPOK = '0193a1b2-0000-7000-8000-0000000000a2';
const BOGOR = '0193a1b2-0000-7000-8000-0000000000a3';

const codeOf = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return (e as { code?: string }).code ?? (e as Error).constructor.name;
  }
  throw new Error('expected a refusal');
};

const setup = () => {
  const areas = new InMemoryAreas().add(
    Area.restore({ id: BEKASI, slug: 'bekasi', name: { en: 'Bekasi' }, status: 'live', hidden: false, sortOrder: 1, boundaryLoaded: true, version: 2 }),
    Area.restore({ id: BOGOR, slug: 'bogor', name: { en: 'Bogor' }, status: 'coming_soon', hidden: true, sortOrder: 3 }),
    Area.restore({ id: DEPOK, slug: 'depok', name: { en: 'Depok' }, status: 'coming_soon', hidden: false, sortOrder: 2, boundaryLoaded: true }),
  );
  const users = new FakeCatalogUsers();
  users.areaCounts.set(BEKASI, 7);
  return { areas, admin: new AdminAreasUseCase(areas, areas, users, new FakeClock(T0)) };
};

describe('Areas in S01 (13.3)', () => {
  it('lists every area in order, hidden ones too, with boundary, version and businesses serving it', async () => {
    const list = await setup().admin.list();
    expect(list.map((a) => [a.slug, a.status, a.hidden, a.boundaryLoaded, a.version, a.businesses])).toEqual([
      ['bekasi', 'live', false, true, 2, 7],
      ['depok', 'coming_soon', false, true, 0, 0],
      ['bogor', 'coming_soon', true, false, 0, 0],
    ]);
    expect(list[0]!.name).toEqual({ en: 'Bekasi' });
  });

  it('renames over the version seen, logged; a stale copy gets 409 and writes nothing', async () => {
    const t = setup();
    const renamed = await t.admin.rename(ADMIN, BEKASI, { version: 2, name: { en: 'Kota Bekasi' } });
    expect(renamed).toMatchObject({ name: { en: 'Kota Bekasi' }, version: 3, businesses: 7 });
    expect(await codeOf(t.admin.rename(ADMIN, BEKASI, { version: 2, name: { en: 'Bekasi' } }))).toBe('CONFLICT');
    expect(await codeOf(t.admin.rename(ADMIN, '0193a1b2-0000-7000-8000-0000000000ff', { version: 0, name: { en: 'X' } }))).toBe('NOT_FOUND');
    expect(t.areas.audit).toEqual([{ adminId: ADMIN, action: 'area.renamed', targetType: 'area', targetId: BEKASI, details: { version: 2 }, at: T0 }]);
  });

  it('hides and shows an area, logged', async () => {
    const t = setup();
    expect(await t.admin.hide(ADMIN, BEKASI, { version: 2 })).toMatchObject({ hidden: true, version: 3 });
    expect(await t.admin.show(ADMIN, BEKASI, { version: 3 })).toMatchObject({ hidden: false, version: 4 });
    expect(await codeOf(t.admin.show(ADMIN, BEKASI, { version: 4 }))).toBe('AREA_NOT_HIDDEN');
    expect(t.areas.audit.map((e) => e.action)).toEqual(['area.hidden', 'area.shown']);
  });

  it('sets a coming-soon area live once its boundary is loaded', async () => {
    const t = setup();
    expect(await t.admin.goLive(ADMIN, DEPOK, { version: 0 })).toMatchObject({ status: 'live', version: 1 });
    expect(await codeOf(t.admin.goLive(ADMIN, BOGOR, { version: 0 }))).toBe('AREA_BOUNDARY_MISSING');
    expect(t.areas.audit).toEqual([{ adminId: ADMIN, action: 'area.went_live', targetType: 'area', targetId: DEPOK, details: {}, at: T0 }]);
  });

  it('reorders every area once; a missing or unknown one is refused', async () => {
    const t = setup();
    const list = await t.admin.reorder(ADMIN, { ids: [DEPOK, BEKASI, BOGOR] });
    expect(list.map((a) => a.slug)).toEqual(['depok', 'bekasi', 'bogor']);
    expect(list.map((a) => a.version)).toEqual([0, 2, 0]);
    expect(await codeOf(t.admin.reorder(ADMIN, { ids: [DEPOK, BEKASI] }))).toBe('AREA_ORDER_INCOMPLETE');
    expect(await codeOf(t.admin.reorder(ADMIN, { ids: [DEPOK, BEKASI, '0193a1b2-0000-7000-8000-0000000000ff'] }))).toBe('AREA_ORDER_INCOMPLETE');
    expect(t.areas.audit).toEqual([{ adminId: ADMIN, action: 'area.reordered', targetType: 'area', details: { count: 3 }, at: T0 }]);
  });
});
