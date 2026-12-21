import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import { AdminProviderReview, AdminProviderSummary, ApiError, AuthSession, Category, ProviderBusiness, SetupChecklist } from '@sernus/contracts';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { z } from 'zod';
import { AppModule } from '../src/app.module.js';
import { CreateAdminUseCase } from '../src/modules/identity/application/create-admin.use-case.js';
import { USER_ACCOUNT_REPOSITORY, type UserAccountRepository } from '../src/modules/identity/application/ports/user-account.repository.js';
import { SessionIssuer } from '../src/modules/identity/application/session-issuer.js';
import { PROVIDER_ORG_REPOSITORY, type ProviderOrgRepository } from '../src/modules/providers/application/ports/provider-org.repository.js';
import { ForgetOwnerIdsUseCase } from '../src/modules/providers/application/review.use-case.js';
import { newId } from '../src/shared/domain/id.js';
import { HousekeepingTasks } from '../src/shared/infrastructure/housekeeping/housekeeping-tasks.js';
import { PrismaService } from '../src/shared/infrastructure/prisma/prisma.service.js';
import { aUser } from './builders/user.builder.js';

// Requires Postgres (migrated) and Redis: `pnpm infra:up` and `pnpm db:migrate` from the repo root.

const errorCode = (body: unknown) => ApiError.parse(body).error.code;
const DAY = 24 * 60 * 60 * 1000;
const standard = { serviceType: 'standard', title: 'AC cleaning', price: 150000, duration: { kind: 'hours', hours: 2 }, maxQuantity: 10 };
const PASSWORD = 'a-long-admin-pass';

describe('Submit for review and Sernus decision (e2e, roadmap 3.5)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let acId: string;
  const http = () => request(app.getHttpServer());

  const account = async () => {
    const digits = String(Math.floor(Math.random() * 1e9)).padStart(9, '0');
    const user = aUser().withId(newId()).withKind('staff').withPhone(`+62815${digits}`).verified().build();
    await app.get<UserAccountRepository>(USER_ACCOUNT_REPOSITORY).save(user);
    const { accessToken } = await app.get(SessionIssuer).start(user);
    return { userId: user.id, auth: `Bearer ${accessToken}` };
  };

  const sernusAdmin = async () => {
    const email = `admin.${Date.now()}.${Math.floor(Math.random() * 1e6)}@sernus.id`;
    const { adminId } = await app.get(CreateAdminUseCase).execute({ email, name: 'Reviewer', password: PASSWORD });
    const session = AuthSession.parse((await http().post('/auth/admin/log-in').send({ email, password: PASSWORD }).expect(200)).body);
    return { adminId, auth: `Bearer ${session.accessToken}` };
  };

  /** A draft with steps 1 to 5 done: basics and a service through the API, the rest straight in. */
  const readyBusiness = async () => {
    const owner = await account();
    const { id: orgId } = ProviderBusiness.parse((await http().post('/provider/business').set('authorization', owner.auth).expect(201)).body);
    await http().put('/provider/profile/basics').set('authorization', owner.auth).send({ name: 'AC Teknik Jaya', categoryId: acId }).expect(200);
    await http().post('/provider/services').set('authorization', owner.auth).send(standard).expect(201);
    const bekasi = await prisma.area.findFirstOrThrow({ where: { slug: 'bekasi' } });
    await prisma.providerOrg.update({ where: { id: orgId }, data: { address: 'Jl. Ahmad Yani No. 1, Bekasi', lat: -6.2383, lng: 106.9756 } });
    await prisma.providerArea.create({ data: { orgId, areaId: bekasi.id } });
    await prisma.providerPaymentMethod.create({
      data: { id: newId(), orgId, kind: 'bank', bank: 'bca', accountNumber: '1234567890', accountHolder: 'Budi Santoso', isMain: true, createdAt: new Date() },
    });
    const ktp = newId();
    await prisma.ownerId.create({ data: { orgId, ktpMediaId: ktp, uploadedAt: new Date() } });
    return { orgId, owner, ktp };
  };

  const submit = (auth: string) => http().post('/provider/setup/submit').set('authorization', auth);
  const checklist = async (auth: string) => SetupChecklist.parse((await http().get('/provider/setup').set('authorization', auth).expect(200)).body);
  const decide = (auth: string, orgId: string, what: string, body: object = {}) => http().post(`/admin/providers/${orgId}/${what}`).set('authorization', auth).send(body);
  const outboxOf = async (orgId: string) =>
    (await prisma.outboxEvent.findMany({ where: { payload: { path: ['orgId'], equals: orgId } }, orderBy: [{ occurredAt: 'asc' }, { id: 'asc' }] })).map((e) => e.type);

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ThrottlerGuard)
      .useValue({ canActivate: () => true })
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    acId = z.array(Category).parse((await http().get('/categories').expect(200)).body).find((c) => c.slug === 'ac')!.id;
  });

  afterAll(async () => {
    await app.close();
  });

  it('OB-06, OB-07: the Owner submits; nothing changes in review; Sernus sees it in To review, checks it and approves', async () => {
    const { orgId, owner, ktp } = await readyBusiness();
    const submitted = SetupChecklist.parse((await submit(owner.auth).expect(200)).body);
    expect(submitted).toMatchObject({ requiredLeft: 0, canSubmit: false, review: null });
    const locked = await http().put('/provider/profile/basics').set('authorization', owner.auth).send({ name: 'Renamed', categoryId: acId }).expect(422);
    expect(errorCode(locked.body)).toBe('BUSINESS_LOCKED');

    const sernus = await sernusAdmin();
    // The queue shows the oldest 200 submissions first; a local database keeps every earlier run's
    // businesses, so date this one back to stay in view whatever else is waiting.
    await prisma.providerOrg.update({ where: { id: orgId }, data: { submittedAt: new Date('2000-01-01T00:00:00Z') } });
    const queue = AdminProviderSummary.array().parse((await http().get('/admin/providers').set('authorization', sernus.auth).expect(200)).body);
    expect(queue.find((p) => p.id === orgId)).toMatchObject({ name: 'AC Teknik Jaya', status: 'in_review', categoryId: acId });

    const detail = AdminProviderReview.parse((await http().get(`/admin/providers/${orgId}`).set('authorization', sernus.auth).expect(200)).body);
    expect(detail).toMatchObject({
      ownerUserId: owner.userId,
      paymentMethods: [{ kind: 'bank', accountNumberLast4: '7890', accountHolder: 'Budi Santoso' }],
      ownerId: { mediaId: ktp },
      services: [{ title: 'AC cleaning' }],
    });
    expect(JSON.stringify(detail)).not.toContain('1234567890');

    const approved = AdminProviderReview.parse((await decide(sernus.auth, orgId, 'approve').expect(200)).body);
    expect(approved.profile.status).toBe('live');
    expect(approved.history.map((h) => [h.action, h.actorId])).toEqual([
      ['submitted', owner.userId],
      ['approved', sernus.adminId],
    ]);
    expect(await outboxOf(orgId)).toEqual(expect.arrayContaining(['ProviderSubmitted', 'ProviderApproved']));
    const log = await prisma.adminAuditEntry.findMany({ where: { adminId: sernus.adminId, targetId: orgId } });
    expect(log.map((e) => [e.action, e.targetType])).toEqual([['provider.approved', 'provider']]);
    // Live: editable again, except the category.
    await http().put('/provider/profile/basics').set('authorization', owner.auth).send({ name: 'AC Teknik Jaya Bekasi', categoryId: acId }).expect(200);
  });

  it('OB-08, OB-09: ask for changes, resubmit, reject, support reopens', async () => {
    const { orgId, owner } = await readyBusiness();
    await submit(owner.auth).expect(200);
    const sernus = await sernusAdmin();
    const flagged = [{ step: 'photos', note: 'Use a photo of your shop' }];
    await decide(sernus.auth, orgId, 'request-changes', { steps: flagged, note: 'Almost there' }).expect(200);
    expect(await checklist(owner.auth)).toMatchObject({ canSubmit: true, review: { decision: 'changes_requested', steps: flagged, note: 'Almost there' } });
    await http().put('/provider/profile/basics').set('authorization', owner.auth).send({ name: 'AC Teknik Jaya', categoryId: acId }).expect(200);

    await submit(owner.auth).expect(200);
    await decide(sernus.auth, orgId, 'reject', { reason: 'id_mismatch' }).expect(200);
    expect(await checklist(owner.auth)).toMatchObject({ canSubmit: false, review: { decision: 'rejected', reason: 'id_mismatch' } });
    expect(errorCode((await submit(owner.auth).expect(422)).body)).toBe('SUBMIT_NOT_ALLOWED');

    const reopened = AdminProviderReview.parse((await decide(sernus.auth, orgId, 'reopen', { note: 'Upload your own KTP' }).expect(200)).body);
    expect(reopened.profile.status).toBe('changes_requested');
    expect(reopened.history.map((h) => h.action)).toEqual(['submitted', 'changes_requested', 'submitted', 'rejected', 'reopened']);
    // Notes stay in the review history: the outbox and the admin log carry ids and codes only.
    const events = await prisma.outboxEvent.findMany({ where: { type: { startsWith: 'Provider' } } });
    const mine = events.map((e) => e.payload as { orgId?: string }).filter((p) => p.orgId === orgId);
    expect(mine).toHaveLength(5);
    const payloads = JSON.stringify(mine);
    expect(payloads).not.toMatch(/Almost there|Use a photo of your shop|Upload your own KTP/);
    const log = await prisma.adminAuditEntry.findMany({ where: { targetId: orgId }, orderBy: [{ at: 'asc' }, { id: 'asc' }] });
    expect(log.map((e) => [e.action, e.details])).toEqual([
      ['provider.changes_requested', { flaggedSteps: 'photos' }],
      ['provider.rejected', { reason: 'id_mismatch' }],
      ['provider.reopened', null],
    ]);
  });

  it('who may: only the Owner submits, only Sernus decides; a business not ready can’t be submitted', async () => {
    const { orgId, owner } = await readyBusiness();
    const admin = await account();
    await prisma.providerMember.create({ data: { id: newId(), orgId, userId: admin.userId, role: 'admin', joinedAt: new Date() } });
    await submit(admin.auth).expect(403);
    await http().get('/admin/providers').set('authorization', owner.auth).expect(403);
    await decide(owner.auth, orgId, 'approve').expect(403);

    await prisma.ownerId.delete({ where: { orgId } });
    expect(errorCode((await submit(owner.auth).expect(422)).body)).toBe('SETUP_INCOMPLETE');
    const sernus = await sernusAdmin();
    expect(errorCode((await decide(sernus.auth, orgId, 'approve').expect(422)).body)).toBe('NOT_IN_REVIEW');
    await decide(sernus.auth, newId(), 'approve').expect(404);
    await decide(sernus.auth, orgId, 'reject', { reason: 'other' }).expect(400);
  });

  it('two admins deciding at once: one decision wins, the other is refused, one history line and one log entry', async () => {
    const { orgId, owner } = await readyBusiness();
    await submit(owner.auth).expect(200);
    const [a, b] = await Promise.all([sernusAdmin(), sernusAdmin()]);
    const results = await Promise.all([decide(a.auth, orgId, 'approve'), decide(b.auth, orgId, 'reject', { reason: 'fake_business' })]);
    // The loser either lost the version check (409) or loaded after the winner saved (422 NOT_IN_REVIEW).
    const [won, lost] = results.map((r) => r.status).toSorted((x, y) => x - y);
    expect(won).toBe(200);
    expect([409, 422]).toContain(lost);
    const decisions = await prisma.providerReview.findMany({ where: { orgId, action: { not: 'submitted' } } });
    expect(decisions).toHaveLength(1);
    expect(await prisma.adminAuditEntry.count({ where: { targetId: orgId } })).toBe(1);
  });

  it('a decision saved on a stale copy writes nothing: no status, history line, event or log entry', async () => {
    const { orgId, owner } = await readyBusiness();
    await submit(owner.auth).expect(200);
    const repo = app.get<ProviderOrgRepository>(PROVIDER_ORG_REPOSITORY);
    const [first, second] = [(await repo.get(orgId))!, (await repo.get(orgId))!];
    const adminId = newId();
    first.approve({ by: adminId, now: new Date() });
    second.reject({ reason: 'fake_business', note: null }, { by: adminId, now: new Date() });
    const entry = (action: string) => [{ adminId, action, targetType: 'provider', targetId: orgId, at: new Date() }];
    expect(await repo.save(first, entry('provider.approved'))).toBe(true);
    expect(await repo.save(second, entry('provider.rejected'))).toBe(false);
    expect((await repo.get(orgId))?.status).toBe('live');
    expect((await prisma.providerReview.findMany({ where: { orgId }, orderBy: [{ at: 'asc' }, { id: 'asc' }] })).map((r) => r.action)).toEqual(['submitted', 'approved']);
    expect((await prisma.adminAuditEntry.findMany({ where: { targetId: orgId } })).map((e) => e.action)).toEqual(['provider.approved']);
    expect(await outboxOf(orgId)).not.toContain('ProviderRejected');
  });

  it('the review history can’t be rewritten, and each line carries what its action needs', async () => {
    const { orgId, owner } = await readyBusiness();
    await submit(owner.auth).expect(200);
    await expect(prisma.providerReview.updateMany({ where: { orgId }, data: { note: 'changed' } })).rejects.toThrow(/append-only/);
    const line = { id: newId(), orgId, actorId: owner.userId, at: new Date() };
    await expect(prisma.providerReview.create({ data: { ...line, action: 'rejected' } })).rejects.toThrow(/provider_reviews_reason_check/);
    await expect(prisma.providerReview.create({ data: { ...line, action: 'changes_requested' } })).rejects.toThrow(/provider_reviews_steps_check/);
    await expect(prisma.providerReview.create({ data: { ...line, action: 'reopened' } })).rejects.toThrow(/provider_reviews_note_check/);
  });

  it('the KTP is deleted 30 days after approval by the housekeeping task', async () => {
    expect(app.get(HousekeepingTasks).get('providers.owner-id-clean-up')).toBeDefined();
    const due = await readyBusiness();
    const recent = await readyBusiness();
    for (const [{ orgId }, daysAgo] of [[due, 31], [recent, 29]] as const) {
      await prisma.providerOrg.update({ where: { id: orgId }, data: { status: 'live', approvedAt: new Date(Date.now() - daysAgo * DAY), submittedAt: new Date() } });
    }
    await app.get(ForgetOwnerIdsUseCase).execute();
    expect(await prisma.ownerId.findUnique({ where: { orgId: due.orgId } })).toBeNull();
    expect(await prisma.ownerId.findUnique({ where: { orgId: recent.orgId } })).not.toBeNull();
  });
});
