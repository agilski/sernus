import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import { ApiError, InvitePreview, MemberActivity, ProviderBusiness, ProviderInvite, TeamMember, type ProviderMemberRole } from '@sernus/contracts';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { USER_ACCOUNT_REPOSITORY, type UserAccountRepository } from '../src/modules/identity/application/ports/user-account.repository.js';
import { SessionIssuer } from '../src/modules/identity/application/session-issuer.js';
import { INVITE_CODES, type InviteCodes } from '../src/modules/providers/application/ports/invite-codes.port.js';
import { INVITE_GUESS_BUDGET } from '../src/modules/providers/application/ports/invite-guess-budget.port.js';
import { INVITE_REPOSITORY, type InviteRepository } from '../src/modules/providers/application/ports/invite.repository.js';
import { Invite } from '../src/modules/providers/domain/invite.js';
import { newId } from '../src/shared/domain/id.js';
import { PrismaService } from '../src/shared/infrastructure/prisma/prisma.service.js';
import { aUser } from './builders/user.builder.js';
import { FakeInviteGuessBudget } from './fakes/team.fakes.js';

// Requires Postgres (migrated) and Redis: `pnpm infra:up` and `pnpm db:migrate` from the repo root.

const errorCode = (body: unknown) => ApiError.parse(body).error.code;

describe('Team and invites (e2e, roadmap 3.6)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const http = () => request(app.getHttpServer());

  const account = async () => {
    const digits = String(Math.floor(Math.random() * 1e9)).padStart(9, '0');
    const user = aUser().withId(newId()).withKind('staff').withPhone(`+62815${digits}`).verified().build();
    await app.get<UserAccountRepository>(USER_ACCOUNT_REPOSITORY).save(user);
    const { accessToken } = await app.get(SessionIssuer).start(user);
    return { userId: user.id, auth: `Bearer ${accessToken}` };
  };

  const business = async () => {
    const owner = await account();
    const { id: orgId } = ProviderBusiness.parse((await http().post('/provider/business').set('authorization', owner.auth).expect(201)).body);
    return { orgId, owner };
  };

  const invite = async (auth: string, role: ProviderMemberRole) =>
    ProviderInvite.parse((await http().post('/provider/team/invites').set('authorization', auth).send({ role }).expect(201)).body);
  const join = (auth: string, code: string) => http().post('/invites/join').set('authorization', auth).send({ code });
  const team = async (auth: string) => TeamMember.array().parse((await http().get('/provider/team').set('authorization', auth).expect(200)).body);

  /** Joins a new staff account with a fresh invite from `by`. */
  const joined = async (by: string, role: ProviderMemberRole) => {
    const { code } = await invite(by, role);
    const who = await account();
    await join(who.auth, code!).expect(200);
    return who;
  };

  // The real budget is one shared Redis counter: test runs would use it up for each other.
  const guesses = new FakeInviteGuessBudget(1_000);

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ThrottlerGuard)
      .useValue({ canActivate: () => true })
      .overrideProvider(INVITE_GUESS_BUDGET)
      .useValue(guesses)
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await app.close();
  });

  it('TM-01, TM-02: the Owner invites an Admin; the code previews without logging in and joins once', async () => {
    const { orgId, owner } = await business();
    await http().put('/provider/profile/basics').set('authorization', owner.auth).send({ name: 'AC Teknik Jaya', categoryId: (await prisma.category.findFirstOrThrow({ where: { slug: 'ac' } })).id }).expect(200);
    const created = await invite(owner.auth, 'admin');
    expect(created).toMatchObject({ role: 'admin', status: 'pending', createdBy: owner.userId, createdByName: 'Siti Rahma' });
    const code = created.code!;

    // Stored sealed and hashed, never readable.
    const row = await prisma.providerInvite.findUniqueOrThrow({ where: { id: created.id } });
    expect(JSON.stringify(row)).not.toContain(code);
    expect((await http().get('/provider/team/invites').set('authorization', owner.auth).expect(200)).body).toMatchObject([{ id: created.id, code }]);

    const preview = InvitePreview.parse((await http().post('/invites/preview').send({ code: code.toLowerCase() }).expect(200)).body);
    expect(preview).toMatchObject({ businessName: 'AC Teknik Jaya', role: 'admin', inviterName: 'Siti Rahma', status: 'pending' });

    const newcomer = await account();
    const business_ = ProviderBusiness.parse((await join(newcomer.auth, code).expect(200)).body);
    expect(business_).toMatchObject({ id: orgId, role: 'admin' });
    expect((await team(newcomer.auth)).map((m) => [m.role, m.isYou])).toEqual([
      ['owner', false],
      ['admin', true],
    ]);
    expect(errorCode((await join((await account()).auth, code).expect(422)).body)).toBe('INVITE_USED');

    const events = (await prisma.outboxEvent.findMany({ where: { type: 'MemberJoined' } })).map((e) => e.payload as { orgId: string; userId: string });
    expect(events.filter((e) => e.orgId === orgId)).toEqual([expect.objectContaining({ userId: newcomer.userId, role: 'admin' })]);
    expect(JSON.stringify(events)).not.toContain(code);
  });

  it('TM-03, TM-04, TM-05: revoked, unknown and someone already in a team', async () => {
    const { owner } = await business();
    const revoked = await invite(owner.auth, 'operator');
    await http().post(`/provider/team/invites/${revoked.id}/revoke`).set('authorization', owner.auth).expect(204);
    expect(errorCode((await join((await account()).auth, revoked.code!).expect(422)).body)).toBe('INVITE_REVOKED');
    await join((await account()).auth, 'ZZZZZZ').expect(404);
    await http().post('/invites/preview').send({ code: 'ZZZZZZ' }).expect(404);
    await http().post('/invites/preview').send({ code: 'bad' }).expect(400);

    const pending = await invite(owner.auth, 'operator');
    const otherOwner = (await business()).owner;
    expect(errorCode((await join(otherOwner.auth, pending.code!).expect(422)).body)).toBe('ALREADY_IN_TEAM');
    expect(InvitePreview.parse((await http().post('/invites/preview').send({ code: pending.code }).expect(200)).body).status).toBe('pending');
    // A customer account can't join.
    await http().post('/invites/join').send({ code: pending.code }).expect(401);
  });

  it('a removed Admin can’t rejoin with an Operator code they saw; the Owner’s Admin invites stay', async () => {
    const { owner } = await business();
    const admin = await joined(owner.auth, 'admin');
    const seenByAdmin = await invite(owner.auth, 'operator');
    const adminInvite = await invite(owner.auth, 'admin');
    const adminsView = ProviderInvite.array().parse((await http().get('/provider/team/invites').set('authorization', admin.auth).expect(200)).body);
    expect(adminsView.find((i) => i.id === seenByAdmin.id)?.code).toBe(seenByAdmin.code);
    const adminMember = (await team(owner.auth)).find((m) => m.userId === admin.userId)!;
    await http().delete(`/provider/team/members/${adminMember.id}`).set('authorization', owner.auth).expect(204);
    expect(errorCode((await join(admin.auth, seenByAdmin.code!).expect(422)).body)).toBe('INVITE_REVOKED');
    const left = ProviderInvite.array().parse((await http().get('/provider/team/invites').set('authorization', owner.auth).expect(200)).body);
    expect(left.map((i) => i.id)).toEqual([adminInvite.id]);
  });

  it('an invite created as its Admin is removed never stays usable', async () => {
    const { orgId, owner } = await business();
    // The repository refuses an inviter who is no longer an active member with that role.
    const gone = await joined(owner.auth, 'admin');
    const goneMember = (await team(owner.auth)).find((m) => m.userId === gone.userId)!;
    await http().delete(`/provider/team/members/${goneMember.id}`).set('authorization', owner.auth).expect(204);
    const invites = app.get<InviteRepository>(INVITE_REPOSITORY);
    const codes = app.get<InviteCodes>(INVITE_CODES);
    const stale = Invite.create({ id: newId(), orgId, role: 'operator', createdBy: gone.userId, now: new Date(), codeHash: codes.hash(newId()), codeSealed: codes.seal('XXXXXX'), linkHash: codes.hash(newId()), linkSealed: codes.seal('x') });
    expect(await invites.create(stale, 20, new Date(), { userId: gone.userId, role: 'admin' })).toBe('inviter_changed');

    // Removals and invites sent at the same moment: whatever was created is revoked.
    for (let round = 0; round < 5; round++) {
      const admin = await joined(owner.auth, 'admin');
      const member = (await team(owner.auth)).find((m) => m.userId === admin.userId)!;
      const [, created] = await Promise.all([
        http().delete(`/provider/team/members/${member.id}`).set('authorization', owner.auth),
        http().post('/provider/team/invites').set('authorization', admin.auth).send({ role: 'operator' }),
      ]);
      if (created.status === 201) {
        const row = await prisma.providerInvite.findUniqueOrThrow({ where: { id: ProviderInvite.parse(created.body).id } });
        expect(row.revokedAt).not.toBeNull();
      }
    }
  });

  it('the link token previews and joins, also while typed codes are paused; it shows only to who may share it', async () => {
    const { owner } = await business();
    const admin = await joined(owner.auth, 'admin');
    const adminInvite = await invite(owner.auth, 'admin');
    const pending = await invite(admin.auth, 'operator');
    expect(pending.linkToken).toMatch(/^[A-Za-z0-9_-]{22}$/);
    const adminsView = ProviderInvite.array().parse((await http().get('/provider/team/invites').set('authorization', admin.auth).expect(200)).body);
    expect(adminsView.find((i) => i.id === adminInvite.id)?.linkToken).toBeNull();
    // Nothing readable in the database.
    const row = await prisma.providerInvite.findUniqueOrThrow({ where: { id: pending.id } });
    expect(JSON.stringify(row)).not.toContain(pending.linkToken!);

    guesses.misses = guesses.limit;
    try {
      await http().post('/invites/preview').send({ code: pending.code }).expect(429);
      expect(InvitePreview.parse((await http().post('/invites/preview').send({ token: pending.linkToken }).expect(200)).body)).toMatchObject({ role: 'operator', status: 'pending' });
      const invitee = await account();
      expect(ProviderBusiness.parse((await http().post('/invites/join').set('authorization', invitee.auth).send({ token: pending.linkToken }).expect(200)).body).role).toBe('operator');
      await http().post('/invites/preview').send({ token: 'A'.repeat(22) }).expect(404);
    } finally {
      guesses.misses = 0;
    }
    await http().post('/invites/preview').send({ token: pending.linkToken, code: pending.code }).expect(400);
    await http().post('/invites/preview').send({ token: 'short' }).expect(400);
  });

  it('too many wrong codes from anyone pause preview and join, even for a right code', async () => {
    const { owner } = await business();
    const pending = await invite(owner.auth, 'operator');
    const before = guesses.misses;
    await http().post('/invites/preview').send({ code: 'YYYYYY' }).expect(404);
    expect(guesses.misses).toBe(before + 1);
    guesses.misses = guesses.limit;
    try {
      expect(errorCode((await http().post('/invites/preview').send({ code: pending.code }).expect(429)).body)).toBe('INVITE_LOOKUPS_PAUSED');
      expect(errorCode((await join((await account()).auth, pending.code!).expect(429)).body)).toBe('INVITE_LOOKUPS_PAUSED');
    } finally {
      guesses.misses = 0;
    }
  });

  it('TM-06: an Admin invites and removes Operators only; Operators don’t manage the team', async () => {
    const { owner } = await business();
    const admin = await joined(owner.auth, 'admin');
    const operator = await joined(admin.auth, 'operator');
    await http().post('/provider/team/invites').set('authorization', admin.auth).send({ role: 'admin' }).expect(403);
    await http().post('/provider/team/invites').set('authorization', operator.auth).send({ role: 'operator' }).expect(403);
    await http().get('/provider/team').set('authorization', operator.auth).expect(403);
    await http().post('/provider/team/invites').set('authorization', owner.auth).send({ role: 'owner' }).expect(400);
    // An Admin sees the Owner's Admin invite, but not its code.
    const adminInvite = await invite(owner.auth, 'admin');
    const seen = ProviderInvite.array().parse((await http().get('/provider/team/invites').set('authorization', admin.auth).expect(200)).body);
    expect(seen.find((i) => i.id === adminInvite.id)).toMatchObject({ status: 'pending', code: null });

    const members = await team(owner.auth);
    const ownerRow = members.find((m) => m.role === 'owner')!;
    const adminRow = members.find((m) => m.userId === admin.userId)!;
    const operatorRow = members.find((m) => m.userId === operator.userId)!;
    await http().delete(`/provider/team/members/${adminRow.id}`).set('authorization', admin.auth).expect(403);
    expect(errorCode((await http().delete(`/provider/team/members/${ownerRow.id}`).set('authorization', owner.auth).expect(422)).body)).toBe('OWNER_STAYS');

    await http().delete(`/provider/team/members/${operatorRow.id}`).set('authorization', admin.auth).expect(204);
    // Access ends on the next request.
    expect(errorCode((await http().get('/provider/business').set('authorization', operator.auth).expect(403)).body)).toBe('NOT_A_MEMBER');
    const removed = (await prisma.outboxEvent.findMany({ where: { type: 'MemberRemoved' } })).map((e) => e.payload as { memberId: string });
    expect(removed.some((p) => p.memberId === operatorRow.id)).toBe(true);
  });

  it('TM-07, TM-14: the Owner changes a role; the activity log shows joined and role changed', async () => {
    const { owner } = await business();
    const operator = await joined(owner.auth, 'operator');
    const row = (await team(owner.auth)).find((m) => m.userId === operator.userId)!;
    await http().put(`/provider/team/members/${row.id}/role`).set('authorization', owner.auth).send({ role: 'admin' }).expect(204);
    expect(ProviderBusiness.parse((await http().get('/provider/business').set('authorization', operator.auth).expect(200)).body).role).toBe('admin');
    const log = MemberActivity.array().parse((await http().get(`/provider/team/members/${row.id}/activity`).set('authorization', owner.auth).expect(200)).body);
    expect(log.map((l) => [l.kind, l.role, l.previousRole, l.actorId])).toEqual([
      ['role_changed', 'admin', 'operator', owner.userId],
      ['joined', 'operator', null, owner.userId],
    ]);
    expect((await http().get(`/provider/team/members/${row.id}/activity?filter=jobs`).set('authorization', owner.auth).expect(200)).body).toEqual([]);
    await http().put(`/provider/team/members/${row.id}/role`).set('authorization', operator.auth).send({ role: 'operator' }).expect(403);
  });

  it('another business’s members and invites are not found', async () => {
    const a = await business();
    const b = await business();
    const bInvite = await invite(b.owner.auth, 'operator');
    const bOwnerRow = (await team(b.owner.auth))[0]!;
    await http().post(`/provider/team/invites/${bInvite.id}/revoke`).set('authorization', a.owner.auth).expect(404);
    await http().get(`/provider/team/members/${bOwnerRow.id}/activity`).set('authorization', a.owner.auth).expect(404);
    await http().delete(`/provider/team/members/${bOwnerRow.id}`).set('authorization', a.owner.auth).expect(404);
  });

  it('at most 20 pending invites, even when added at once (per-business lock)', async () => {
    const { owner } = await business();
    const results = await Promise.all(Array.from({ length: 24 }, () => http().post('/provider/team/invites').set('authorization', owner.auth).send({ role: 'operator' })));
    expect(results.filter((r) => r.status === 201)).toHaveLength(20);
    expect(results.filter((r) => r.status === 422).every((r) => errorCode(r.body) === 'TOO_MANY_INVITES')).toBe(true);
  });

  it('an invite used on a stale copy joins nobody: one invite, one member', async () => {
    const { owner } = await business();
    const { code } = await invite(owner.auth, 'operator');
    const repo = app.get<InviteRepository>(INVITE_REPOSITORY);
    const hash = app.get<InviteCodes>(INVITE_CODES).hash(code!);
    const [first, second] = [(await repo.findByCodeHash(hash))!, (await repo.findByCodeHash(hash))!];
    const [x, y] = [await account(), await account()];
    expect(await repo.join(first, first.accept({ memberId: newId(), userId: x.userId, now: new Date() }))).toBe('joined');
    expect(await repo.join(second, second.accept({ memberId: newId(), userId: y.userId, now: new Date() }))).toBe('invite_gone');
    expect(await prisma.providerMember.count({ where: { userId: y.userId } })).toBe(0);
  });

  it('the database keeps one Owner, owner-free invites and an append-only activity log', async () => {
    const { orgId, owner } = await business();
    const other = await account();
    await expect(prisma.providerMember.create({ data: { id: newId(), orgId, userId: other.userId, role: 'owner', joinedAt: new Date() } })).rejects.toThrow(/Unique constraint|P2002/);
    const base = { id: newId(), orgId, codeHash: newId(), codeSealed: 'x', createdBy: owner.userId, createdAt: new Date(), expiresAt: new Date(Date.now() + 1000) };
    await expect(prisma.providerInvite.create({ data: { ...base, role: 'owner' } })).rejects.toThrow(/invites_role_check/);
    await joined(owner.auth, 'operator');
    await expect(prisma.memberActivity.updateMany({ where: { orgId }, data: { actorId: null } })).rejects.toThrow(/append-only/);
  });
});
