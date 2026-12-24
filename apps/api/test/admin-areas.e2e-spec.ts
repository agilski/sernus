import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import { AdminArea, ApiError, Area, AuthSession, ProviderBusiness, ProviderProfile, ProviderSearchResult } from '@sernus/contracts';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { z } from 'zod';
import { AppModule } from '../src/app.module.js';
import { CreateAdminUseCase } from '../src/modules/identity/application/create-admin.use-case.js';
import { USER_ACCOUNT_REPOSITORY, type UserAccountRepository } from '../src/modules/identity/application/ports/user-account.repository.js';
import { SessionIssuer } from '../src/modules/identity/application/session-issuer.js';
import { newId } from '../src/shared/domain/id.js';
import { PrismaService } from '../src/shared/infrastructure/prisma/prisma.service.js';
import { aUser } from './builders/user.builder.js';

// Requires Postgres (migrated) and Redis from `pnpm infra:up`. Works on areas it makes itself and
// removes them afterwards; the launch areas get their order back (other specs read the list exactly).

const PASSWORD = 'a-long-admin-pass';
const errorOf = (body: unknown) => ApiError.parse(body).error;

describe('Areas in S01 (e2e, roadmap 13.3)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const http = () => request(app.getHttpServer());
  const made: string[] = [];
  const orgs: string[] = [];
  let launchOrder: { id: string; sortOrder: number }[] = [];

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(ThrottlerGuard).useValue({ canActivate: () => true }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    launchOrder = await prisma.area.findMany({ select: { id: true, sortOrder: true } });
  });

  afterAll(async () => {
    await prisma.providerArea.deleteMany({ where: { areaId: { in: made } } });
    // The businesses stay (like other specs' ones), only without the test cities.
    await prisma.providerOrg.updateMany({ where: { id: { in: orgs } }, data: { status: 'draft' } });
    await prisma.area.deleteMany({ where: { id: { in: made } } });
    for (const { id, sortOrder } of launchOrder) await prisma.area.update({ where: { id }, data: { sortOrder } });
    await app.close();
  });

  const staff = async () => {
    const digits = String(Math.floor(Math.random() * 1e9)).padStart(9, '0');
    const user = aUser().withId(newId()).withKind('staff').withPhone(`+62817${digits}`).verified().build();
    await app.get<UserAccountRepository>(USER_ACCOUNT_REPOSITORY).save(user);
    const { accessToken } = await app.get(SessionIssuer).start(user);
    return { userId: user.id, auth: `Bearer ${accessToken}` };
  };

  const sernusAdmin = async () => {
    const email = `admin.${Date.now()}.${Math.floor(Math.random() * 1e6)}@sernus.id`;
    const { adminId } = await app.get(CreateAdminUseCase).execute({ email, name: 'Areas', password: PASSWORD });
    const session = AuthSession.parse((await http().post('/auth/admin/log-in').send({ email, password: PASSWORD }).expect(200)).body);
    return { adminId, auth: `Bearer ${session.accessToken}` };
  };

  const send = (method: 'post' | 'put', path: string, auth: string, body: object) =>
    http()[method](path).set('authorization', auth).set('idempotency-key', newId()).send(body);
  const list = async (auth: string) => AdminArea.array().parse((await http().get('/admin/areas').set('authorization', auth).expect(200)).body);
  const publicAreas = async () => z.array(Area).parse((await http().get('/areas').expect(200)).body);
  const bekasi = async () => (await prisma.area.findUniqueOrThrow({ where: { slug: 'bekasi' } })).id;

  /** A coming-soon city of our own, hidden from the public list until a test shows it; with a boundary if asked. */
  const city = async (opts: { boundary?: boolean; live?: boolean } = {}) => {
    const id = newId();
    made.push(id);
    const slug = `e2e_${Date.now().toString(36)}_${Math.floor(Math.random() * 1e6)}`;
    await prisma.area.create({ data: { id, slug, name: { en: 'Testville' }, status: 'coming_soon', hidden: true, sortOrder: 900, createdAt: new Date() } });
    if (opts.boundary || opts.live) await prisma.$executeRaw`UPDATE catalog.areas SET boundary = ST_Multi(ST_MakeEnvelope(90, -10.01, 90.01, -10, 4326)) WHERE id = ${id}::uuid`;
    if (opts.live) await prisma.area.update({ where: { id }, data: { status: 'live', hidden: false } });
    return id;
  };

  it('lists every area with boundary, version and businesses; renames over the version seen; staff are refused', async () => {
    const admin = await sernusAdmin();
    const owner = await staff();
    await http().get('/admin/areas').set('authorization', owner.auth).expect(403);
    const id = await city();

    const all = await list(admin.auth);
    expect(all.find((a) => a.slug === 'bekasi')).toMatchObject({ status: 'live', hidden: false, boundaryLoaded: true });
    expect(all.find((a) => a.id === id)).toMatchObject({ status: 'coming_soon', hidden: true, boundaryLoaded: false, version: 0, businesses: 0 });

    const renamed = AdminArea.parse((await send('put', `/admin/areas/${id}`, admin.auth, { version: 0, name: { en: 'Kota Testville', id: 'Kota Testville' } }).expect(200)).body);
    expect(renamed).toMatchObject({ name: { en: 'Kota Testville', id: 'Kota Testville' }, version: 1 });
    await send('put', `/admin/areas/${id}`, admin.auth, { version: 0, name: { en: 'Again' } }).expect(409);
    expect(errorOf((await send('put', `/admin/areas/${id}`, admin.auth, { version: 1, name: { en: '' } }).expect(400)).body).code).toBe('VALIDATION_FAILED');
    await send('put', `/admin/areas/${newId()}`, admin.auth, { version: 0, name: { en: 'X' } }).expect(404);

    const audit = await prisma.adminAuditEntry.findMany({ where: { targetId: id } });
    expect(audit.map((a) => [a.action, a.adminId, a.targetType, a.details])).toEqual([['area.renamed', admin.adminId, 'area', { version: 0 }]]);
  });

  it('shows a hidden area, and sets it live only once its boundary is loaded', async () => {
    const admin = await sernusAdmin();
    const bare = await city();
    const ready = await city({ boundary: true });

    await send('post', `/admin/areas/${ready}/show`, admin.auth, { version: 0 }).expect(200);
    expect((await publicAreas()).find((a) => a.id === ready)).toMatchObject({ status: 'coming_soon' });
    expect(errorOf((await send('post', `/admin/areas/${ready}/show`, admin.auth, { version: 1 }).expect(422)).body).code).toBe('AREA_NOT_HIDDEN');

    expect(errorOf((await send('post', `/admin/areas/${bare}/go-live`, admin.auth, { version: 0 }).expect(422)).body).code).toBe('AREA_BOUNDARY_MISSING');
    expect(AdminArea.parse((await send('post', `/admin/areas/${ready}/go-live`, admin.auth, { version: 1 }).expect(200)).body)).toMatchObject({ status: 'live', version: 2 });
    expect((await publicAreas()).find((a) => a.id === ready)).toMatchObject({ status: 'live' });
    expect(errorOf((await send('post', `/admin/areas/${ready}/go-live`, admin.auth, { version: 2 }).expect(422)).body).code).toBe('AREA_ALREADY_LIVE');
    expect((await prisma.adminAuditEntry.findMany({ where: { targetId: ready }, orderBy: [{ at: 'asc' }, { id: 'asc' }] })).map((a) => a.action)).toEqual(['area.shown', 'area.went_live']);
  });

  it('a hidden area: businesses serving it keep it, nobody newly picks it, and it is no customer city filter', async () => {
    const admin = await sernusAdmin();
    const owner = await staff();
    const area = await city({ live: true });
    const tag = `Areas${Date.now().toString(36)}`;

    // A live business serving it, found by that city filter.
    const liveOrg = newId();
    orgs.push(liveOrg);
    const ac = await prisma.category.findUniqueOrThrow({ where: { slug: 'ac' } });
    await prisma.providerOrg.create({
      data: { id: liveOrg, name: `${tag} AC`, categoryId: ac.id, status: 'live', submittedAt: new Date(), approvedAt: new Date(), address: 'Jl. Uji 1', lat: -6.24, lng: 106.99, createdAt: new Date(), areas: { create: [{ areaId: area }] } },
    });
    const search = async (areaIds: string) => ProviderSearchResult.parse((await http().get('/providers').query({ q: tag, areaIds }).expect(200)).body).items.map((i) => i.id);
    expect(await search(area)).toEqual([liveOrg]);

    // A draft business that picked it while it was offered.
    const { id: draftOrg } = ProviderBusiness.parse((await http().post('/provider/business').set('authorization', owner.auth).expect(201)).body);
    orgs.push(draftOrg);
    const location = (areaIds: string[]) => ({ address: 'Jl. Ahmad Yani No. 1, Bekasi', lat: -6.2383, lng: 106.9756, areaIds });
    const save = (areaIds: string[]) => http().put('/provider/profile/location').set('authorization', owner.auth).send(location(areaIds));
    await save([await bekasi(), area]).expect(200);

    const hidden = AdminArea.parse((await send('post', `/admin/areas/${area}/hide`, admin.auth, { version: 0 }).expect(200)).body);
    expect(hidden).toMatchObject({ hidden: true, version: 1, businesses: 2 });
    expect(errorOf((await send('post', `/admin/areas/${area}/hide`, admin.auth, { version: 1 }).expect(422)).body).code).toBe('AREA_ALREADY_HIDDEN');
    expect((await publicAreas()).some((a) => a.id === area)).toBe(false);

    expect(await search(area)).toEqual([]);
    expect(await search(`${area},${await bekasi()}`)).toEqual([]);
    expect(ProviderProfile.parse((await save([await bekasi(), area]).expect(200)).body).areaIds).toEqual(expect.arrayContaining([area]));
    await save([await bekasi()]).expect(200);
    expect(errorOf((await save([await bekasi(), area]).expect(422)).body)).toMatchObject({ code: 'AREA_NOT_AVAILABLE', details: { areaIds: [area] } });

    await send('post', `/admin/areas/${area}/show`, admin.auth, { version: 1 }).expect(200);
    expect(await search(area)).toEqual([liveOrg]);
  });

  it('reorders every area once; a missing one is refused and the order is logged', async () => {
    const admin = await sernusAdmin();
    await city();
    const ids = (await list(admin.auth)).map((a) => a.id);
    expect(errorOf((await send('put', '/admin/areas/order', admin.auth, { ids: ids.slice(1) }).expect(422)).body).code).toBe('AREA_ORDER_INCOMPLETE');
    const reversed = [...ids].reverse();
    expect(AdminArea.array().parse((await send('put', '/admin/areas/order', admin.auth, { ids: reversed }).expect(200)).body).map((a) => a.id)).toEqual(reversed);
    const entry = await prisma.adminAuditEntry.findFirstOrThrow({ where: { adminId: admin.adminId, action: 'area.reordered' } });
    expect(entry).toMatchObject({ targetType: 'area', targetId: null, details: { count: ids.length } });
  });
});
