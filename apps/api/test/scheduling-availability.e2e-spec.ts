import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import { ApiError, ProviderAvailability, ProviderBusiness, ProviderSearchResult, PublicProviderProfile, TeamMember } from '@sernus/contracts';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { USER_ACCOUNT_REPOSITORY, type UserAccountRepository } from '../src/modules/identity/application/ports/user-account.repository.js';
import { SessionIssuer } from '../src/modules/identity/application/session-issuer.js';
import { addDays, localDate } from '../src/shared/domain/zoned-time.js';
import { newId } from '../src/shared/domain/id.js';
import { PrismaService } from '../src/shared/infrastructure/prisma/prisma.service.js';
import { aUser } from './builders/user.builder.js';

// Requires Postgres (migrated) and Redis from `pnpm infra:up`. Runs on the real clock, so dates are
// picked a few days ahead (past the 2-hour lead time) and today's slots are checked against now.

const errorCode = (body: unknown) => ApiError.parse(body).error.code;
const ZONE = 'Asia/Jakarta';

describe('Availability (e2e, roadmap 5.1)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const http = () => request(app.getHttpServer());
  /** In every name made here, so searches see only this run's providers. */
  const tag = `zs${Math.random().toString(36).slice(2, 8)}`;
  const today = () => localDate(new Date(), ZONE);

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ThrottlerGuard)
      .useValue({ canActivate: () => true })
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await app.close();
  });

  const account = async () => {
    const digits = String(Math.floor(Math.random() * 1e9)).padStart(9, '0');
    const user = aUser().withId(newId()).withKind('staff').withPhone(`+62815${digits}`).verified().build();
    await app.get<UserAccountRepository>(USER_ACCOUNT_REPOSITORY).save(user);
    const { accessToken } = await app.get(SessionIssuer).start(user);
    return { userId: user.id, auth: `Bearer ${accessToken}` };
  };

  /**
   * A live business opened by its Owner (who takes jobs from the start), open 08:00–17:00 every
   * day, with one standard service. Setup and review have their own e2e specs.
   */
  const liveBusiness = async (name: string, status: 'live' | 'draft' = 'live') => {
    const owner = await account();
    const { id: orgId } = ProviderBusiness.parse((await http().post('/provider/business').set('authorization', owner.auth).expect(201)).body);
    const now = new Date();
    const ac = await prisma.category.findFirstOrThrow({ where: { slug: 'ac' } });
    const bekasi = await prisma.area.findFirstOrThrow({ where: { slug: 'bekasi' } });
    await prisma.providerOrg.update({
      where: { id: orgId },
      data: {
        name: `${tag} ${name}`,
        status,
        submittedAt: status === 'live' ? now : null,
        approvedAt: status === 'live' ? now : null,
        categoryId: ac.id,
        address: 'Jl. Ahmad Yani 1, Bekasi',
        lat: -6.24,
        lng: 106.99,
        areas: { create: [{ areaId: bekasi.id }] },
      },
    });
    await prisma.workingHours.deleteMany({ where: { orgId } });
    await prisma.workingHours.createMany({ data: [1, 2, 3, 4, 5, 6, 7].map((weekday) => ({ orgId, weekday, opensMinute: 8 * 60, closesMinute: 17 * 60 })) });
    await prisma.serviceListing.create({
      data: { id: newId(), orgId, serviceType: 'standard', title: 'AC cleaning', price: 150_000, durationKind: 'hours', durationHours: 1, maxQuantity: 1, status: 'active', createdAt: now, updatedAt: now },
    });
    return { orgId, owner };
  };

  const member = async (orgId: string, role: 'admin' | 'operator') => {
    const who = await account();
    const id = newId();
    await prisma.providerMember.create({ data: { id, orgId, userId: who.userId, role, joinedAt: new Date() } });
    return { ...who, memberId: id };
  };

  const availability = async (orgId: string, query: Record<string, string>) =>
    ProviderAvailability.parse((await http().get(`/providers/${orgId}/availability`).query(query).expect(200)).body);
  const team = async (auth: string) => TeamMember.array().parse((await http().get('/provider/team').set('authorization', auth).expect(200)).body);

  it('free slots by day for a live provider: hourly from opening, closed dates with their reason', async () => {
    const { orgId } = await liveBusiness('Slots AC');
    const from = addDays(today(), 3);
    await prisma.closedDate.create({ data: { orgId, date: new Date(`${addDays(from, 1)}T00:00:00Z`), reason: 'Stocktake' } });
    const result = await availability(orgId, { from, days: '2' });
    expect(result.timeZone).toBe(ZONE);
    expect(result.days[0]).toMatchObject({ date: from, hours: { opens: '08:00', closes: '17:00' }, closed: false });
    expect(result.days[0]!.slots.map((s) => s.time)).toEqual(['08:00', '09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00']);
    expect(result.days[0]!.slots[0]!.start).toBe(new Date(`${from}T08:00:00+07:00`).toISOString());
    expect(result.days[1]).toMatchObject({ date: addDays(from, 1), closed: true, closedReason: 'Stocktake', slots: [] });
  });

  it('BK-10: today’s slots start at least 2 hours from now; nothing past 30 days', async () => {
    const { orgId } = await liveBusiness('Lead AC');
    const before = Date.now();
    const result = await availability(orgId, { days: '1' });
    expect(result.days[0]!.date).toBe(today());
    for (const slot of result.days[0]!.slots) expect(Date.parse(slot.start)).toBeGreaterThanOrEqual(before + 2 * 60 * 60 * 1000 - 1000);
    const edge = await availability(orgId, { from: addDays(today(), 29), days: '2' });
    expect(edge.days.map((d) => d.slots.length)).toEqual([9, 0]);
    expect((await http().get(`/providers/${orgId}/availability`).query({ days: '31' }).expect(400)).body).toMatchObject({ error: { code: 'VALIDATION_FAILED' } });
  });

  it('not found unless live', async () => {
    const { orgId } = await liveBusiness('Draft AC', 'draft');
    expect(errorCode((await http().get(`/providers/${orgId}/availability`).expect(404)).body)).toBe('NOT_FOUND');
    expect(errorCode((await http().get(`/providers/${newId()}/availability`).expect(404)).body)).toBe('NOT_FOUND');
  });

  it('Takes jobs: the Owner sets it for themselves or an Admin, an Admin for themselves; a business nobody takes jobs at is full', async () => {
    const { orgId, owner } = await liveBusiness('Solo AC');
    const admin = await member(orgId, 'admin');
    const operator = await member(orgId, 'operator');
    const ownerMember = (await team(owner.auth)).find((m) => m.role === 'owner')!;
    expect((await team(owner.auth)).map((m) => [m.role, m.takesJobs])).toEqual([
      ['owner', true],
      ['admin', false],
      ['operator', true],
    ]);
    const put = (auth: string, memberId: string, takesJobs: boolean) => http().put(`/provider/team/members/${memberId}/takes-jobs`).set('authorization', auth).send({ takesJobs });
    await put(owner.auth, admin.memberId, true).expect(204);
    await put(admin.auth, admin.memberId, false).expect(204);
    expect(errorCode((await put(admin.auth, ownerMember.id, false).expect(403)).body)).toBe('FORBIDDEN');
    expect(errorCode((await put(owner.auth, operator.memberId, false).expect(422)).body)).toBe('OPERATORS_TAKE_JOBS');
    expect(errorCode((await put(operator.auth, operator.memberId, false).expect(403)).body)).toBe('FORBIDDEN');

    const from = addDays(today(), 3);
    await prisma.providerMember.update({ where: { id: operator.memberId }, data: { removedAt: new Date() } });
    expect((await availability(orgId, { from, days: '1' })).days[0]!.slots).toHaveLength(9);
    await put(owner.auth, ownerMember.id, false).expect(204);
    expect((await availability(orgId, { from, days: '1' })).days[0]).toMatchObject({ hours: { opens: '08:00' }, slots: [] });
  });

  it('search orders free providers first on a picked date and counts their slots; the profile shows today’s hours', async () => {
    const full = await liveBusiness('Alpha Full');
    await prisma.providerMember.updateMany({ where: { orgId: full.orgId }, data: { takesJobs: false } });
    const free = await liveBusiness('Beta Free');
    const date = addDays(today(), 3);
    const ours = (r: ProviderSearchResult) => r.items.filter((c) => c.id === free.orgId || c.id === full.orgId);
    const result = ProviderSearchResult.parse((await http().get('/providers').query({ q: tag, when: date }).expect(200)).body);
    expect(ours(result).map((c) => [c.id, c.available, c.freeInWindow?.count])).toEqual([
      [free.orgId, true, 9],
      [full.orgId, false, 0],
    ]);
    expect(ours(result)[0]!.freeInWindow!.first).toBe(new Date(`${date}T08:00:00+07:00`).toISOString());
    const relevance = ProviderSearchResult.parse((await http().get('/providers').query({ q: tag, when: date, sort: 'relevance' }).expect(200)).body);
    expect(ours(relevance).map((c) => c.id)).toEqual([free.orgId, full.orgId]);
    // Full providers sink below every free one.
    expect(result.items.at(-1)!.available).toBe(false);

    const profile = PublicProviderProfile.parse((await http().get(`/providers/${free.orgId}`).expect(200)).body);
    expect(profile.openToday).toEqual({ opens: '08:00', closes: '17:00' });
    expect(profile.nextFreeSlot).not.toBeNull();
  });
});
