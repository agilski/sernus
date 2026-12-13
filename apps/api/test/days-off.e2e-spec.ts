import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import { ApiError, DayOffRequest, MemberActivity, ProviderAvailability, ProviderBusiness, TeamMember, TeamSchedule } from '@sernus/contracts';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { USER_ACCOUNT_REPOSITORY, type UserAccountRepository } from '../src/modules/identity/application/ports/user-account.repository.js';
import { SessionIssuer } from '../src/modules/identity/application/session-issuer.js';
import { addDays, localDate } from '../src/shared/domain/zoned-time.js';
import { newId } from '../src/shared/domain/id.js';
import { PrismaService } from '../src/shared/infrastructure/prisma/prisma.service.js';
import { aUser } from './builders/user.builder.js';

// Requires Postgres (migrated) and Redis from `pnpm infra:up`. Runs on the real clock, so dates
// are picked a few days ahead.

const errorCode = (body: unknown) => ApiError.parse(body).error.code;
const ZONE = 'Asia/Jakarta';

describe('Days off and the team schedule (e2e, roadmap 5.3)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const http = () => request(app.getHttpServer());
  const tag = `zd${Math.random().toString(36).slice(2, 8)}`;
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

  const ask = (auth: string, body: object) => http().post('/provider/days-off').set('authorization', auth).send(body);
  const created = async (auth: string, body: object) => DayOffRequest.parse((await ask(auth, body).expect(201)).body);
  const act = (auth: string, id: string, what: 'approve' | 'decline') => http().post(`/provider/days-off/${id}/${what}`).set('authorization', auth);
  const list = async (auth: string, query: Record<string, string> = {}) =>
    DayOffRequest.array().parse((await http().get('/provider/days-off').query(query).set('authorization', auth).expect(200)).body);
  const schedule = async (auth: string, date: string) => TeamSchedule.parse((await http().get('/provider/schedule').query({ date }).set('authorization', auth).expect(200)).body);
  const slots = async (orgId: string, from: string) =>
    ProviderAvailability.parse((await http().get(`/providers/${orgId}/availability`).query({ from, days: '1' }).expect(200)).body).days[0]!.slots.length;

  it('approved days off take members out of free slots and show as leave on the schedule', async () => {
    const { orgId, owner } = await liveBusiness('Leave AC');
    const operator = await member(orgId, 'operator');
    const day = addDays(today(), 4);
    expect(await slots(orgId, day)).toBe(9);

    const own = await created(owner.auth, { dates: [day] });
    expect(own).toMatchObject({ status: 'approved', days: [{ date: day, cancelled: false }] });
    expect(await slots(orgId, day)).toBe(9); // the Operator still takes jobs that day

    const asked = await created(operator.auth, { dates: [day] });
    expect(asked).toMatchObject({ status: 'pending', canCancel: true, canDecide: false });
    expect(await slots(orgId, day)).toBe(9); // pending isn't leave
    expect((await act(owner.auth, asked.id, 'approve').expect(200)).body).toMatchObject({ status: 'approved' });
    expect(await slots(orgId, day)).toBe(0);

    const board = await schedule(owner.auth, day);
    expect(board).toMatchObject({ date: day, timeZone: ZONE, hours: { opens: '08:00', closes: '17:00' }, closed: false });
    expect(board.members.map((m) => [m.role, m.onLeave, m.jobs])).toEqual([
      ['owner', true, []],
      ['operator', true, []],
    ]);

    // Cancelling an approved request frees its upcoming dates again.
    expect((await http().delete(`/provider/days-off/${asked.id}`).set('authorization', operator.auth).expect(200)).body).toMatchObject({ days: [{ date: day, cancelled: true }] });
    expect(await slots(orgId, day)).toBe(9);
    expect(errorCode((await http().delete(`/provider/days-off/${asked.id}`).set('authorization', operator.auth).expect(422)).body)).toBe('NOTHING_UPCOMING');
  });

  it('who decides: an Admin’s own go to the Owner; Operators see their own and not the schedule', async () => {
    const owner = await account();
    await http().post('/provider/business').set('authorization', owner.auth).expect(201);
    const orgId = (await prisma.providerMember.findFirstOrThrow({ where: { userId: owner.userId, removedAt: null } })).orgId;
    const admin = await member(orgId, 'admin');
    const admin2 = await member(orgId, 'admin');
    const operator = await member(orgId, 'operator');
    const day = addDays(today(), 5);

    const adminOwn = await created(admin.auth, { dates: [day, addDays(day, 1)] });
    expect(adminOwn.status).toBe('pending');
    expect(errorCode((await act(admin2.auth, adminOwn.id, 'approve').expect(403)).body)).toBe('FORBIDDEN');
    expect(errorCode((await ask(admin.auth, { memberId: admin2.memberId, dates: [day] }).expect(403)).body)).toBe('FORBIDDEN');
    expect((await act(owner.auth, adminOwn.id, 'decline').expect(200)).body).toMatchObject({ status: 'declined', days: [{ cancelled: true }, { cancelled: true }] });
    expect(errorCode((await act(owner.auth, adminOwn.id, 'approve').expect(422)).body)).toBe('NOT_PENDING');

    const set = await created(admin.auth, { memberId: operator.memberId, dates: [day] });
    expect(set.status).toBe('approved');
    const opView = await list(operator.auth);
    expect(opView.map((r) => r.id)).toEqual([set.id]);
    expect(opView[0]).toMatchObject({ canDecide: false, canCancel: true });
    expect((await list(owner.auth, { status: 'declined' })).map((r) => r.id)).toEqual([adminOwn.id]);
    expect(errorCode((await http().get('/provider/schedule').query({ date: day }).set('authorization', operator.auth).expect(403)).body)).toBe('FORBIDDEN');

    const log = MemberActivity.array().parse((await http().get(`/provider/team/members/${operator.memberId}/activity`).set('authorization', owner.auth).expect(200)).body);
    expect(log[0]).toMatchObject({ kind: 'days_off_set', actorId: admin.userId, dates: [day] });
  });

  it('rules: one request per date, today to a year ahead, at most 14 dates; other businesses can’t touch it', async () => {
    const { orgId, owner } = await liveBusiness('Rules AC');
    const operator = await member(orgId, 'operator');
    const day = addDays(today(), 6);
    const first = await created(operator.auth, { dates: [day] });
    expect(errorCode((await ask(operator.auth, { dates: [day, addDays(day, 1)] }).expect(422)).body)).toBe('DAY_OFF_EXISTS');
    expect(errorCode((await ask(operator.auth, { dates: [addDays(today(), -1)] }).expect(422)).body)).toBe('DATE_OUT_OF_RANGE');
    expect(errorCode((await ask(operator.auth, { dates: [addDays(today(), 366)] }).expect(422)).body)).toBe('DATE_OUT_OF_RANGE');
    const fifteen = Array.from({ length: 15 }, (_, i) => addDays(day, i + 10));
    expect(errorCode((await ask(operator.auth, { dates: fifteen }).expect(400)).body)).toBe('VALIDATION_FAILED');

    const other = await liveBusiness('Other AC');
    expect(errorCode((await act(other.owner.auth, first.id, 'approve').expect(404)).body)).toBe('NOT_FOUND');
    expect(errorCode((await ask(other.owner.auth, { memberId: operator.memberId, dates: [day] }).expect(404)).body)).toBe('NOT_FOUND');

    // Withdrawn: the date is free to ask for again.
    expect((await http().delete(`/provider/days-off/${first.id}`).set('authorization', owner.auth).expect(200)).body).toMatchObject({ status: 'withdrawn' });
    expect((await created(operator.auth, { dates: [day] })).status).toBe('pending');
  });

  it('two approvals racing: one wins, the other is told it changed', async () => {
    const { orgId, owner } = await liveBusiness('Race AC');
    const admin = await member(orgId, 'admin');
    const operator = await member(orgId, 'operator');
    const asked = await created(operator.auth, { dates: [addDays(today(), 7)] });
    const results = await Promise.all([act(owner.auth, asked.id, 'approve'), act(admin.auth, asked.id, 'decline')]);
    const statuses = results.map((r) => r.status).toSorted((a, b) => a - b);
    expect(statuses[0]).toBe(200);
    expect([409, 422]).toContain(statuses[1]);
    const team = TeamMember.array().parse((await http().get('/provider/team').set('authorization', owner.auth).expect(200)).body);
    expect(team.length).toBe(3);
  });
});
