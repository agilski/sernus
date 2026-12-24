import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import { AdminCategory, AdminCategorySuggestion, ApiError, AuthSession, Category, ProviderBusiness, ProviderProfile } from '@sernus/contracts';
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

// Requires Postgres (migrated) and Redis from `pnpm infra:up`. Every category made here is removed
// afterwards (other specs read the launch list exactly).

const PASSWORD = 'a-long-admin-pass';
const errorOf = (body: unknown) => ApiError.parse(body).error;

describe('Categories in S01 (e2e, roadmap 13.3)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const http = () => request(app.getHttpServer());
  const made: string[] = [];
  const movedOrgs: string[] = [];

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(ThrottlerGuard).useValue({ canActivate: () => true }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    const ac = await prisma.category.findUniqueOrThrow({ where: { slug: 'ac' } });
    await prisma.providerOrg.updateMany({ where: { id: { in: movedOrgs } }, data: { categoryId: ac.id } });
    await prisma.category.deleteMany({ where: { id: { in: made } } });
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
    const { adminId } = await app.get(CreateAdminUseCase).execute({ email, name: 'Catalog', password: PASSWORD });
    const session = AuthSession.parse((await http().post('/auth/admin/log-in').send({ email, password: PASSWORD }).expect(200)).body);
    return { adminId, auth: `Bearer ${session.accessToken}` };
  };

  const send = (method: 'post' | 'put', path: string, auth: string, body: object) =>
    http()[method](path).set('authorization', auth).set('idempotency-key', newId()).send(body);
  const list = async (auth: string) => AdminCategory.array().parse((await http().get('/admin/categories').set('authorization', auth).expect(200)).body);
  const slug = () => `e2e_${Date.now().toString(36)}_${Math.floor(Math.random() * 1e6)}`;

  const add = async (auth: string) => {
    const created = AdminCategory.parse((await send('post', '/admin/categories', auth, { slug: slug(), name: { en: 'Pest control' } }).expect(201)).body);
    made.push(created.id);
    return created;
  };

  it('adds a category with the AC rules, edits its rules and questions over the version seen, and logs each change', async () => {
    const admin = await sernusAdmin();
    const owner = await staff();
    await http().get('/admin/categories').set('authorization', owner.auth).expect(403);

    const pest = await add(admin.auth);
    const ac = (await list(admin.auth)).find((c) => c.slug === 'ac')!;
    expect(pest).toMatchObject({ hidden: false, version: 0, businesses: 0, workWord: ac.workWord, briefFields: ac.briefFields });
    const order = (await list(admin.auth)).map((c) => c.slug);
    expect(order.indexOf(pest.slug)).toBe(order.indexOf('other') - 1);
    expect(errorOf((await send('post', '/admin/categories', admin.auth, { slug: pest.slug, name: { en: 'Again' } }).expect(422)).body).code).toBe('CATEGORY_SLUG_TAKEN');

    const rules = {
      workWord: 'session',
      doerTitle: 'therapist',
      evidencePhotosRequired: false,
      briefFields: [
        { key: 'rooms', type: 'number', label: { en: 'Rooms' }, required: true, min: 1 },
        { key: 'access', type: 'text', label: { en: 'Access notes' }, required: false },
      ],
      durationPreset: 'hours',
      serviceTypes: ['standard'],
    };
    const edited = AdminCategory.parse((await send('put', `/admin/categories/${pest.id}`, admin.auth, { version: 0, name: { en: 'Pest control', id: 'Pembasmi hama' }, ...rules }).expect(200)).body);
    expect(edited).toMatchObject({ version: 1, name: { en: 'Pest control', id: 'Pembasmi hama' }, ...rules });
    await send('put', `/admin/categories/${pest.id}`, admin.auth, { version: 0, name: { en: 'Late' }, ...rules }).expect(409);
    const dupKeys = { ...rules, briefFields: [rules.briefFields[0], rules.briefFields[0]] };
    await send('put', `/admin/categories/${pest.id}`, admin.auth, { version: 1, name: { en: 'X' }, ...dupKeys }).expect(400);

    // The public list carries the new rules at once.
    const pub = z.array(Category).parse((await http().get('/categories').expect(200)).body).find((c) => c.id === pest.id)!;
    expect(pub).toMatchObject({ workWord: 'session', hidden: false, serviceTypes: ['standard'] });

    const audit = await prisma.adminAuditEntry.findMany({ where: { targetId: pest.id }, orderBy: [{ at: 'asc' }, { id: 'asc' }] });
    expect(audit.map((a) => [a.adminId, a.action, a.targetType, a.details])).toEqual([
      [admin.adminId, 'category.created', 'category', { slug: pest.slug }],
      [admin.adminId, 'category.updated', 'category', { version: 0 }],
    ]);
  });

  it('a hidden category can’t be picked by a new business but stays with one already in it; delete only when hidden and unused', async () => {
    const admin = await sernusAdmin();
    const pest = await add(admin.auth);
    const owner = await staff();
    const { id: orgId } = ProviderBusiness.parse((await http().post('/provider/business').set('authorization', owner.auth).expect(201)).body);
    const basics = { name: 'Bebas Hama', details: null, yearsExperience: null, categoryId: pest.id };
    await http().put('/provider/profile/basics').set('authorization', owner.auth).send(basics).expect(200);
    movedOrgs.push(orgId);

    // Not hidden yet: refused. In use: refused. Other: never.
    expect(errorOf((await send('post', `/admin/categories/${pest.id}/delete`, admin.auth, { version: 0 }).expect(422)).body).code).toBe('CATEGORY_NOT_HIDDEN');
    const hidden = AdminCategory.parse((await send('post', `/admin/categories/${pest.id}/hide`, admin.auth, { version: 0 }).expect(200)).body);
    expect(hidden).toMatchObject({ hidden: true, version: 1, businesses: 1 });
    const inUse = errorOf((await send('post', `/admin/categories/${pest.id}/delete`, admin.auth, { version: 1 }).expect(422)).body);
    expect([inUse.code, inUse.details]).toEqual(['CATEGORY_IN_USE', { businesses: 1 }]);
    const other = (await list(admin.auth)).find((c) => c.slug === 'other')!;
    expect(errorOf((await send('post', `/admin/categories/${other.id}/hide`, admin.auth, { version: other.version }).expect(422)).body).code).toBe('CATEGORY_REQUIRED');

    // The business in it keeps it; a new one can't pick it.
    await http().put('/provider/profile/basics').set('authorization', owner.auth).send({ ...basics, name: 'Bebas Hama Bekasi' }).expect(200);
    const newcomer = await staff();
    await http().post('/provider/business').set('authorization', newcomer.auth).expect(201);
    const refused = await http().put('/provider/profile/basics').set('authorization', newcomer.auth).send(basics).expect(422);
    expect(errorOf(refused.body).code).toBe('CATEGORY_HIDDEN');
    expect(z.array(Category).parse((await http().get('/categories').expect(200)).body).find((c) => c.id === pest.id)!.hidden).toBe(true);

    // Unused and hidden: deleted. Shown again meanwhile: the stale delete loses.
    const spare = await add(admin.auth);
    await send('post', `/admin/categories/${spare.id}/hide`, admin.auth, { version: 0 }).expect(200);
    await send('post', `/admin/categories/${spare.id}/show`, admin.auth, { version: 1 }).expect(200);
    await send('post', `/admin/categories/${spare.id}/delete`, admin.auth, { version: 1 }).expect(409);
    await send('post', `/admin/categories/${spare.id}/hide`, admin.auth, { version: 2 }).expect(200);
    await send('post', `/admin/categories/${spare.id}/delete`, admin.auth, { version: 3 }).expect(204);
    expect(await prisma.category.findUnique({ where: { id: spare.id } })).toBeNull();
    expect((await prisma.adminAuditEntry.findMany({ where: { targetId: spare.id }, orderBy: [{ at: 'asc' }, { id: 'asc' }] })).map((a) => a.action)).toEqual([
      'category.created',
      'category.hidden',
      'category.shown',
      'category.hidden',
      'category.deleted',
    ]);
  });

  it('puts every category in a new order, and back; Other stays last', async () => {
    const admin = await sernusAdmin();
    const pest = await add(admin.auth);
    const all = await list(admin.auth);
    const other = all.find((c) => c.slug === 'other')!;
    const before = all.filter((c) => c.id !== other.id).map((c) => c.id);
    await send('put', '/admin/categories/order', admin.auth, { ids: before.slice(1) }).expect(422);
    await send('put', '/admin/categories/order', admin.auth, { ids: [...before, other.id] }).expect(422);
    const moved = [pest.id, ...before.filter((id) => id !== pest.id)];
    expect(AdminCategory.array().parse((await send('put', '/admin/categories/order', admin.auth, { ids: moved }).expect(200)).body).map((c) => c.id)).toEqual([...moved, other.id]);
    await send('put', '/admin/categories/order', admin.auth, { ids: before }).expect(200);
    expect((await list(admin.auth)).map((c) => c.id)).toEqual([...before, other.id]);
    expect((await prisma.category.findUniqueOrThrow({ where: { id: other.id } })).sortOrder).toBe(1000);
  });

  it('"Other" suggestions: listed for Sernus, declined with a reason (the team told), suggested again, then merged into a new category', async () => {
    const admin = await sernusAdmin();
    const owner = await staff();
    const { id: orgId } = ProviderBusiness.parse((await http().post('/provider/business').set('authorization', owner.auth).expect(201)).body);
    movedOrgs.push(orgId);
    const other = (await list(admin.auth)).find((c) => c.slug === 'other')!;
    const basics = (suggestedCategory: string) => ({ name: 'Kolam Jernih', details: null, yearsExperience: null, categoryId: other.id, suggestedCategory });
    await http().put('/provider/profile/basics').set('authorization', owner.auth).send(basics('Pool cleaning')).expect(200);

    await http().get('/admin/category-suggestions').set('authorization', owner.auth).expect(403);
    const listed = AdminCategorySuggestion.array().parse((await http().get('/admin/category-suggestions').set('authorization', admin.auth).expect(200)).body);
    expect(listed.find((x) => x.orgId === orgId)).toMatchObject({ businessName: 'Kolam Jernih', status: 'draft', suggestion: 'Pool cleaning' });

    const path = (action: string) => `/admin/category-suggestions/${orgId}/${action}`;
    await send('post', path('decline'), admin.auth, { suggestion: 'Pond cleaning', reason: 'unclear' }).expect(409);
    await send('post', path('decline'), admin.auth, { suggestion: 'Pool cleaning', reason: 'unclear', note: 'x' }).expect(400);
    await send('post', path('decline'), admin.auth, { suggestion: 'Pool cleaning', reason: 'unclear' }).expect(204);
    const declined = ProviderProfile.parse((await http().get('/provider/profile').set('authorization', owner.auth).expect(200)).body);
    expect(declined).toMatchObject({ categoryId: other.id, suggestedCategory: null, suggestionDeclined: { reason: 'unclear' } });
    expect(errorOf((await send('post', path('decline'), admin.auth, { suggestion: 'Pool cleaning', reason: 'unclear' }).expect(422)).body).code).toBe('NO_CATEGORY_SUGGESTION');

    // Suggested again: the decline is cleared. Sernus adds the category, then merges the business into it.
    await http().put('/provider/profile/basics').set('authorization', owner.auth).send(basics('Swimming pool cleaning')).expect(200);
    expect(ProviderProfile.parse((await http().get('/provider/profile').set('authorization', owner.auth).expect(200)).body).suggestionDeclined).toBeNull();
    expect(errorOf((await send('post', path('merge'), admin.auth, { suggestion: 'Swimming pool cleaning', categoryId: other.id }).expect(422)).body).code).toBe('CATEGORY_SUGGESTION_TARGET');
    const pool = await add(admin.auth);
    await send('post', path('merge'), admin.auth, { suggestion: 'Swimming pool cleaning', categoryId: pool.id }).expect(204);
    expect(ProviderProfile.parse((await http().get('/provider/profile').set('authorization', owner.auth).expect(200)).body)).toMatchObject({ categoryId: pool.id, suggestedCategory: null, suggestionDeclined: null });
    expect((await list(admin.auth)).find((c) => c.id === pool.id)!.businesses).toBe(1);

    const events = await prisma.outboxEvent.findMany({ where: { type: { in: ['CategorySuggestionDeclined', 'CategorySuggestionMerged'] }, payload: { path: ['orgId'], equals: orgId } }, orderBy: { id: 'asc' } });
    expect(events.map((e) => [e.type, e.payload])).toEqual([
      ['CategorySuggestionDeclined', { orgId, reason: 'unclear', by: admin.adminId }],
      ['CategorySuggestionMerged', { orgId, categoryId: pool.id, by: admin.adminId }],
    ]);
    const audit = await prisma.adminAuditEntry.findMany({ where: { targetId: orgId }, orderBy: [{ at: 'asc' }, { id: 'asc' }] });
    expect(audit.map((a) => [a.action, a.details])).toEqual([
      ['provider.category_suggestion_declined', { reason: 'unclear' }],
      ['provider.category_suggestion_merged', { categoryId: pool.id }],
    ]);
    expect(JSON.stringify(audit)).not.toContain('pool cleaning');
  });
});
