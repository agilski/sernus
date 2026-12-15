import type { ProviderMemberRole } from '@sernus/contracts';
import type { JobStep } from './ports/team.repository.js';
import { policyFor } from '../../../shared/application/access/provider-policy.js';
import { ForbiddenError, NotFoundError } from '../../../shared/domain/errors.js';
import { FakeClock } from '../../../../test/fakes/identity.fakes.js';
import { InMemoryProviderOrgs } from '../../../../test/fakes/providers.fakes.js';
import { FakeHeldBookings } from '../../../../test/fakes/days-off.fakes.js';
import { FakeAccountNames, FakeInviteCodes, FakeInviteGuessBudget, FakeJobTransfers, InMemoryInvites, InMemoryTeam } from '../../../../test/fakes/team.fakes.js';
import { FakeUnitOfWork } from '../../../../test/fakes/scheduling.fakes.js';
import { RuleViolationError } from '../../../shared/domain/errors.js';
import { ProviderOrg } from '../domain/provider-org.js';
import {
  ChangeRoleUseCase,
  CreateInviteUseCase,
  JoinTeamUseCase,
  ListInvitesUseCase,
  ListTeamUseCase,
  MemberActivityUseCase,
  PreviewInviteUseCase,
  RecordJobActivityUseCase,
  RecordJobStepUseCase,
  RemoveMemberUseCase,
  ResendInviteUseCase,
  RevokeInviteUseCase,
  SetTakesJobsUseCase,
} from './team.use-case.js';

const T0 = new Date('2026-12-11T03:00:00.000Z');
const DAY_MINUTES = 24 * 60;
const id = (n: number) => `0193a1b2-0000-7000-8000-${String(n).padStart(12, '0')}`;
const ORG = id(1);
const OTHER_ORG = id(2);

const setup = ({ guessLimit }: { guessLimit?: number } = {}) => {
  const guesses = new FakeInviteGuessBudget(guessLimit);
  const orgs = new InMemoryProviderOrgs();
  const team = new InMemoryTeam(orgs);
  const invites = new InMemoryInvites(orgs, team);
  const codes = new FakeInviteCodes();
  const names = new FakeAccountNames();
  const clock = new FakeClock(T0);
  const held = new FakeHeldBookings();
  const transfers = new FakeJobTransfers();
  const uow = new FakeUnitOfWork();
  const business = (orgId: string, ownerUserId: string, name: string) => {
    const { org, owner } = ProviderOrg.start({ orgId, memberId: id(Number(ownerUserId.slice(-3)) + 100), userId: ownerUserId, now: T0 });
    orgs.orgs.set(orgId, ProviderOrg.restore({ ...org.snapshot(), name }));
    orgs.members.push(owner);
    return owner;
  };
  const owner = business(ORG, id(901), 'AC Teknik Jaya');
  business(OTHER_ORG, id(951), 'Other');
  names.names.set(id(901), 'Budi');
  const add = (n: number, role: ProviderMemberRole, orgId = ORG) => {
    const m = { id: id(n + 100), orgId, userId: id(n), role, joinedAt: T0, removedAt: null, takesJobs: false };
    orgs.members.push(m);
    return m;
  };
  const admin = add(902, 'admin');
  const operator = add(903, 'operator');
  const as = (m: { userId: string; orgId: string; role: ProviderMemberRole }) => {
    const context = { userId: m.userId, orgId: m.orgId, role: m.role };
    return { ...context, policy: policyFor(context) };
  };
  return {
    orgs,
    team,
    invites,
    guesses,
    codes,
    names,
    clock,
    held,
    transfers,
    owner: as(owner),
    admin: as(admin),
    operator: as(operator),
    ids: { owner, admin, operator },
    add,
    as,
    create: new CreateInviteUseCase(invites, codes, clock, names),
    list: new ListInvitesUseCase(invites, codes, clock, names),
    revoke: new RevokeInviteUseCase(invites, codes, clock, names),
    resend: new ResendInviteUseCase(invites, codes, clock, names),
    preview: new PreviewInviteUseCase(invites, codes, guesses, orgs, names, clock),
    join: new JoinTeamUseCase(invites, codes, guesses, orgs, clock),
    listTeam: new ListTeamUseCase(team, names),
    changeRole: new ChangeRoleUseCase(team, held, transfers, clock),
    remove: new RemoveMemberUseCase(team, held, transfers, uow, clock),
    takesJobs: new SetTakesJobsUseCase(team, held, transfers, clock),
    activity: new MemberActivityUseCase(team, names),
    jobActivity: new RecordJobActivityUseCase(team),
    jobSteps: new RecordJobStepUseCase(team),
  };
};
const staff = (n: number) => ({ userId: id(n), kind: 'staff' as const, sessionId: id(n + 500) });

describe('Invites (TM-01, TM-05)', () => {
  it('an Admin invites an Operator: a pending code to copy, sealed in storage', async () => {
    const s = setup();
    const invite = await s.create.execute(s.admin, { role: 'operator' });
    expect(invite).toMatchObject({ role: 'operator', status: 'pending', code: 'K7M222', createdBy: s.ids.admin.userId, expiresAt: '2026-12-18T03:00:00.000Z' });
    expect(s.invites.invites.get(invite.id)?.snapshot()).toMatchObject({ codeHash: 'hash:K7M222', codeSealed: 'sealed:K7M222' });
    expect((await s.list.execute(s.owner)).map((i) => [i.id, i.code])).toEqual([[invite.id, 'K7M222']]);
  });

  it('only the Owner invites an Admin; Operators can’t invite', async () => {
    const s = setup();
    await expect(s.create.execute(s.admin, { role: 'admin' })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(s.create.execute(s.operator, { role: 'operator' })).rejects.toBeInstanceOf(ForbiddenError);
    expect((await s.create.execute(s.owner, { role: 'admin' })).role).toBe('admin');
  });

  it('an Admin sees an Admin invite but not its code (only the Owner may share it)', async () => {
    const s = setup();
    const ad = await s.create.execute(s.owner, { role: 'admin' });
    const op = await s.create.execute(s.admin, { role: 'operator' });
    const seen = await s.list.execute(s.admin);
    expect(seen.find((i) => i.id === ad.id)).toMatchObject({ status: 'pending', code: null, linkToken: null });
    expect(seen.find((i) => i.id === op.id)).toMatchObject({ code: op.code, linkToken: op.linkToken });
    expect((await s.list.execute(s.owner)).find((i) => i.id === ad.id)?.code).toBe(ad.code);
  });

  it('a code already taken is replaced by another', async () => {
    const s = setup();
    s.codes.queued.push('AAAAAA', 'AAAAAA', 'BBBBBB');
    await s.create.execute(s.owner, { role: 'operator' });
    expect((await s.create.execute(s.owner, { role: 'operator' })).code).toBe('BBBBBB');
  });

  it('at most 20 pending', async () => {
    const s = setup();
    for (let i = 0; i < 20; i++) await s.create.execute(s.owner, { role: 'operator' });
    await expect(s.create.execute(s.owner, { role: 'operator' })).rejects.toMatchObject({ code: 'TOO_MANY_INVITES' });
  });

  it('revoke a pending invite; an Admin can’t revoke an Admin invite', async () => {
    const s = setup();
    const op = await s.create.execute(s.admin, { role: 'operator' });
    const ad = await s.create.execute(s.owner, { role: 'admin' });
    await expect(s.revoke.execute(s.admin, ad.id)).rejects.toBeInstanceOf(ForbiddenError);
    await s.revoke.execute(s.admin, op.id);
    expect((await s.list.execute(s.owner)).map((i) => i.id)).toEqual([ad.id]);
    await expect(s.revoke.execute(s.owner, op.id)).rejects.toMatchObject({ code: 'INVITE_NOT_PENDING' });
  });

  it('expired: no code shown; resend makes a new one and retires the old (TM-03)', async () => {
    const s = setup();
    const old = await s.create.execute(s.owner, { role: 'operator' });
    await expect(s.resend.execute(s.owner, old.id)).rejects.toMatchObject({ code: 'INVITE_NOT_EXPIRED' });
    s.clock.advanceMinutes(8 * DAY_MINUTES);
    expect(await s.list.execute(s.owner)).toMatchObject([{ id: old.id, status: 'expired', code: null }]);
    const fresh = await s.resend.execute(s.owner, old.id);
    expect(fresh).toMatchObject({ role: 'operator', status: 'pending' });
    expect((await s.list.execute(s.owner)).map((i) => i.id)).toEqual([fresh.id]);
  });

  it('another business’s invite is not found', async () => {
    const s = setup();
    const invite = await s.create.execute(s.owner, { role: 'operator' });
    const otherOwner = s.as({ userId: id(951), orgId: OTHER_ORG, role: 'owner' });
    await expect(s.revoke.execute(otherOwner, invite.id)).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('Joining (TM-02, TM-03, TM-04)', () => {
  it('preview shows the business, role and inviter; the code joins with that role, once', async () => {
    const s = setup();
    const { code } = await s.create.execute(s.owner, { role: 'admin' });
    expect(await s.preview.execute({ code: 'k7m222' })).toEqual({ businessName: 'AC Teknik Jaya', role: 'admin', inviterName: 'Budi', status: 'pending', expiresAt: '2026-12-18T03:00:00.000Z' });
    const joined = await s.join.execute(staff(904), { code: code! });
    expect(joined).toMatchObject({ id: ORG, name: 'AC Teknik Jaya', role: 'admin' });
    expect(await s.orgs.findActive(id(904))).toEqual({ orgId: ORG, role: 'admin' });
    expect(s.team.events.map((e) => e.type)).toEqual(['MemberJoined']);
    await expect(s.join.execute(staff(905), { code: code! })).rejects.toMatchObject({ code: 'INVITE_USED' });
    expect((await s.preview.execute({ code: code! })).status).toBe('used');
  });

  it('expired, revoked or unknown codes don’t join', async () => {
    const s = setup();
    const a = await s.create.execute(s.owner, { role: 'operator' });
    const b = await s.create.execute(s.owner, { role: 'operator' });
    await s.revoke.execute(s.owner, b.id);
    await expect(s.join.execute(staff(905), { code: b.code! })).rejects.toMatchObject({ code: 'INVITE_REVOKED' });
    s.clock.advanceMinutes(8 * DAY_MINUTES);
    await expect(s.join.execute(staff(904), { code: a.code! })).rejects.toMatchObject({ code: 'INVITE_EXPIRED' });
    await expect(s.join.execute(staff(904), { code: 'ZZZZZZ' })).rejects.toBeInstanceOf(NotFoundError);
    await expect(s.preview.execute({ code: 'ZZZZZZ' })).rejects.toBeInstanceOf(NotFoundError);
  });

  it('someone already in a team must be removed first; the invite stays usable', async () => {
    const s = setup();
    const { code } = await s.create.execute(s.owner, { role: 'operator' });
    await expect(s.join.execute(staff(951), { code: code! })).rejects.toMatchObject({ code: 'ALREADY_IN_TEAM' });
    expect((await s.preview.execute({ code: code! })).status).toBe('pending');
  });
});

describe('Invite links', () => {
  it('each invite gets its own link token, shown like the code', async () => {
    const s = setup();
    const a = await s.create.execute(s.owner, { role: 'operator' });
    const b = await s.create.execute(s.owner, { role: 'operator' });
    expect(a.linkToken).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(b.linkToken).not.toBe(a.linkToken);
    expect(s.invites.invites.get(a.id)!.snapshot()).toMatchObject({ linkHash: `hash:${a.linkToken}`, linkSealed: `sealed:${a.linkToken}` });
  });

  it('the link previews and joins without the wrong-code budget, even while typed codes are paused', async () => {
    const s = setup({ guessLimit: 0 });
    const { code, linkToken } = await s.create.execute(s.owner, { role: 'operator' });
    await expect(s.preview.execute({ code: code! })).rejects.toMatchObject({ code: 'INVITE_LOOKUPS_PAUSED' });
    expect(await s.preview.execute({ token: linkToken! })).toMatchObject({ businessName: 'AC Teknik Jaya', role: 'operator', status: 'pending' });
    expect(await s.join.execute(staff(904), { token: linkToken! })).toMatchObject({ id: ORG, role: 'operator' });
    await expect(s.join.execute(staff(905), { token: linkToken! })).rejects.toMatchObject({ code: 'INVITE_USED' });
    await expect(s.preview.execute({ token: 'A'.repeat(22) })).rejects.toBeInstanceOf(NotFoundError);
    expect(s.guesses.misses).toBe(0);
  });

  it('resend gives a new link; the old one stops working', async () => {
    const s = setup();
    const old = await s.create.execute(s.owner, { role: 'operator' });
    s.clock.advanceMinutes(8 * DAY_MINUTES);
    const fresh = await s.resend.execute(s.owner, old.id);
    expect(fresh.linkToken).not.toBe(old.linkToken);
    await expect(s.join.execute(staff(904), { token: old.linkToken! })).rejects.toMatchObject({ code: 'INVITE_REVOKED' });
    expect(await s.join.execute(staff(904), { token: fresh.linkToken! })).toMatchObject({ role: 'operator' });
  });
});

describe('Guessing codes', () => {
  it('after too many wrong codes from anyone, preview and join pause, even for a right code', async () => {
    const s = setup({ guessLimit: 2 });
    const { code } = await s.create.execute(s.owner, { role: 'operator' });
    await expect(s.preview.execute({ code: 'ZZZZZZ' })).rejects.toBeInstanceOf(NotFoundError);
    await expect(s.join.execute(staff(904), { code: 'YYYYYY' })).rejects.toBeInstanceOf(NotFoundError);
    await expect(s.preview.execute({ code: code! })).rejects.toMatchObject({ code: 'INVITE_LOOKUPS_PAUSED' });
    await expect(s.join.execute(staff(904), { code: code! })).rejects.toMatchObject({ code: 'INVITE_LOOKUPS_PAUSED' });
    expect(s.guesses.misses).toBe(2);
    expect(await s.orgs.findActive(id(904))).toBeNull();
  });

  it('codes that exist are not misses, even used, revoked or expired ones', async () => {
    const s = setup({ guessLimit: 1 });
    const a = await s.create.execute(s.owner, { role: 'operator' });
    const b = await s.create.execute(s.owner, { role: 'operator' });
    await s.revoke.execute(s.owner, b.id);
    await s.preview.execute({ code: a.code! });
    await expect(s.join.execute(staff(951), { code: a.code! })).rejects.toMatchObject({ code: 'ALREADY_IN_TEAM' });
    await expect(s.join.execute(staff(905), { code: b.code! })).rejects.toMatchObject({ code: 'INVITE_REVOKED' });
    await s.join.execute(staff(904), { code: a.code! });
    await expect(s.join.execute(staff(906), { code: a.code! })).rejects.toMatchObject({ code: 'INVITE_USED' });
    expect(s.guesses.misses).toBe(0);
  });
});

describe('The team (TM-06, TM-07, TM-13, TM-14)', () => {
  it('lists active members, Owner first, with names; Operators don’t see it', async () => {
    const s = setup();
    s.names.names.set(id(902), 'Sari');
    const members = await s.listTeam.execute(s.admin);
    expect(members.map((m) => [m.role, m.name, m.isYou])).toEqual([
      ['owner', 'Budi', false],
      ['admin', 'Sari', true],
      ['operator', null, false],
    ]);
    await expect(s.listTeam.execute(s.operator)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('only the Owner changes roles; never the Owner’s; logged', async () => {
    const s = setup();
    await expect(s.changeRole.execute(s.admin, s.ids.operator.id, { role: 'admin' })).rejects.toBeInstanceOf(ForbiddenError);
    await s.changeRole.execute(s.owner, s.ids.operator.id, { role: 'admin' });
    expect(await s.orgs.findActive(s.ids.operator.userId)).toEqual({ orgId: ORG, role: 'admin' });
    await expect(s.changeRole.execute(s.owner, s.ids.owner.id, { role: 'admin' })).rejects.toMatchObject({ code: 'OWNER_STAYS' });
    const log = await s.activity.execute(s.owner, s.ids.operator.id, 'all');
    expect(log).toMatchObject([{ kind: 'role_changed', category: 'account', role: 'admin', previousRole: 'operator', actorId: s.ids.owner.userId, actorName: 'Budi' }]);
    expect(await s.activity.execute(s.owner, s.ids.operator.id, 'jobs')).toEqual([]);
  });

  it('an invite from someone removed or demoted since they were checked isn’t saved', async () => {
    const s = setup();
    const staleAdmin = s.admin;
    await s.remove.execute(s.owner, s.ids.admin.id);
    await expect(s.create.execute(staleAdmin, { role: 'operator' })).rejects.toBeInstanceOf(ForbiddenError);
    const staleOperatorTurnedAdmin = s.as({ ...s.ids.operator, role: 'admin' });
    await expect(s.create.execute(staleOperatorTurnedAdmin, { role: 'operator' })).rejects.toBeInstanceOf(ForbiddenError);
    expect(s.invites.invites.size).toBe(0);
  });

  it('removing an Admin revokes the pending invites whose codes they could see', async () => {
    const s = setup();
    const byOwner = await s.create.execute(s.owner, { role: 'operator' });
    const byAdmin = await s.create.execute(s.admin, { role: 'operator' });
    const adminInvite = await s.create.execute(s.owner, { role: 'admin' });
    await s.remove.execute(s.owner, s.ids.admin.id);
    const revoked = (id: string) => s.invites.invites.get(id)!.snapshot().revokedAt;
    expect(revoked(byOwner.id)).toEqual(T0);
    expect(revoked(byAdmin.id)).toEqual(T0);
    expect(revoked(adminInvite.id)).toBeNull();
    // The removed Admin can't come back with a code they saw.
    await expect(s.join.execute(staff(902), { code: byOwner.code! })).rejects.toMatchObject({ code: 'INVITE_REVOKED' });
  });

  it('demoting an Admin revokes those invites too; removing an Operator or promoting revokes none', async () => {
    const s = setup();
    const pending = await s.create.execute(s.owner, { role: 'operator' });
    await s.changeRole.execute(s.owner, s.ids.operator.id, { role: 'admin' });
    await s.remove.execute(s.owner, s.add(906, 'operator').id);
    expect(s.invites.invites.get(pending.id)!.snapshot().revokedAt).toBeNull();
    await s.changeRole.execute(s.owner, s.ids.admin.id, { role: 'operator' });
    expect(s.invites.invites.get(pending.id)!.snapshot().revokedAt).toEqual(T0);
  });

  it('an Admin removes Operators only; access ends at once; the Owner can’t be removed', async () => {
    const s = setup();
    await expect(s.remove.execute(s.admin, s.ids.owner.id)).rejects.toBeInstanceOf(ForbiddenError);
    const otherAdmin = s.add(906, 'admin');
    await expect(s.remove.execute(s.admin, otherAdmin.id)).rejects.toBeInstanceOf(ForbiddenError);
    await s.remove.execute(s.admin, s.ids.operator.id);
    expect(await s.orgs.findActive(s.ids.operator.userId)).toBeNull();
    expect(s.team.events.map((e) => e.type)).toEqual(['MemberRemoved']);
    await expect(s.remove.execute(s.owner, s.ids.owner.id)).rejects.toMatchObject({ code: 'OWNER_STAYS' });
    await expect(s.remove.execute(s.owner, s.ids.operator.id)).rejects.toBeInstanceOf(NotFoundError);
    // A removed member's log stays readable.
    expect((await s.activity.execute(s.owner, s.ids.operator.id, 'account')).map((a) => a.kind)).toEqual(['removed']);
  });

  it('another business’s member is not found', async () => {
    const s = setup();
    const stranger = s.add(960, 'operator', OTHER_ORG);
    await expect(s.remove.execute(s.owner, stranger.id)).rejects.toBeInstanceOf(NotFoundError);
    await expect(s.activity.execute(s.owner, stranger.id, 'all')).rejects.toBeInstanceOf(NotFoundError);
  });

  it('Takes jobs: the Owner sets it for themselves or an Admin; an Admin for themselves only (5.1)', async () => {
    const s = setup();
    const flag = async () => Object.fromEntries((await s.listTeam.execute(s.owner)).map((m) => [m.role, m.takesJobs]));
    expect(await flag()).toEqual({ owner: true, admin: false, operator: true });
    await s.takesJobs.execute(s.owner, s.ids.admin.id, { takesJobs: true });
    await s.takesJobs.execute(s.owner, s.ids.owner.id, { takesJobs: false });
    expect(await flag()).toEqual({ owner: false, admin: true, operator: true });
    await s.takesJobs.execute(s.admin, s.ids.admin.id, { takesJobs: false });
    expect(await flag()).toMatchObject({ admin: false });
    await expect(s.takesJobs.execute(s.admin, s.ids.owner.id, { takesJobs: true })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(s.takesJobs.execute(s.admin, s.add(906, 'admin').id, { takesJobs: true })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(s.takesJobs.execute(s.operator, s.ids.operator.id, { takesJobs: false })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(s.takesJobs.execute(s.owner, s.ids.operator.id, { takesJobs: false })).rejects.toMatchObject({ code: 'OPERATORS_TAKE_JOBS' });
    const stranger = s.add(960, 'admin', OTHER_ORG);
    await expect(s.takesJobs.execute(s.owner, stranger.id, { takesJobs: true })).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('Team changes can’t leave a held booking with nobody (decided 2026-12-13)', () => {
  const needed = expect.objectContaining({ code: 'BOOKINGS_NEED_MEMBER', details: { bookingIds: ['booking-1'] } });

  it('removing an Operator a held booking needs is refused; nothing changes', async () => {
    const s = setup();
    s.held.stranding = (c) => (c.withoutMembers?.includes(s.ids.operator.id) ? ['booking-1'] : []);
    await expect(s.remove.execute(s.owner, s.ids.operator.id)).rejects.toEqual(needed);
    expect((await s.listTeam.execute(s.owner)).map((m) => m.id)).toContain(s.ids.operator.id);
  });

  it('turning Takes jobs off is refused when a held booking needs them; turning it on asks nothing', async () => {
    const s = setup();
    s.held.stranding = () => ['booking-1'];
    await expect(s.takesJobs.execute(s.owner, s.ids.owner.id, { takesJobs: false })).rejects.toEqual(needed);
    await s.takesJobs.execute(s.owner, s.ids.admin.id, { takesJobs: true });
    expect(s.held.asked.map((a) => a.change)).toEqual([{ withoutMembers: [s.ids.owner.id] }]);
  });

  it('making an Operator an Admin (who doesn’t take jobs) is refused when a held booking needs them', async () => {
    const s = setup();
    s.held.stranding = () => ['booking-1'];
    await expect(s.changeRole.execute(s.owner, s.ids.operator.id, { role: 'admin' })).rejects.toEqual(needed);
    s.held.stranding = () => [];
    await s.changeRole.execute(s.owner, s.ids.operator.id, { role: 'admin' });
    expect(s.held.asked.at(-1)?.change).toEqual({ withoutMembers: [s.ids.operator.id] });
  });

  it('removing an Admin who doesn’t take jobs asks nothing', async () => {
    const s = setup();
    s.held.stranding = () => ['booking-1'];
    await s.remove.execute(s.owner, s.ids.admin.id);
    expect(s.held.asked).toEqual([]);
  });
});


describe('A member with jobs (roadmap 6.4)', () => {
  const codeOf = async (p: Promise<unknown>) => {
    try {
      await p;
    } catch (e) {
      return e instanceof RuleViolationError ? { code: e.code, details: e.details } : (e as Error).constructor.name;
    }
    return 'no error';
  };
  const stillThere = async (s: ReturnType<typeof setup>) => (await s.listTeam.execute(s.owner)).map((m) => m.id).includes(s.ids.operator.id);

  it('MEMBER_ON_JOB while a job is On the way or On progress, even with a replacement', async () => {
    const s = setup();
    s.transfers.jobs.set(s.ids.operator.id, { upcoming: ['b1'], started: ['b2'] });
    expect(await codeOf(s.remove.execute(s.owner, s.ids.operator.id, s.ids.owner.id))).toEqual({ code: 'MEMBER_ON_JOB', details: { bookingIds: ['b2'] } });
    expect(s.transfers.moved).toEqual([]);
    expect(await stillThere(s)).toBe(true);
  });

  it('REPLACEMENT_NEEDED with upcoming jobs and no replacement named', async () => {
    const s = setup();
    s.transfers.jobs.set(s.ids.operator.id, { upcoming: ['b1', 'b3'], started: [] });
    expect(await codeOf(s.remove.execute(s.owner, s.ids.operator.id))).toEqual({ code: 'REPLACEMENT_NEEDED', details: { bookingIds: ['b1', 'b3'] } });
    expect(await stillThere(s)).toBe(true);
  });

  it('moves every upcoming job to the replacement, then removes, in one unit of work', async () => {
    const s = setup();
    s.transfers.jobs.set(s.ids.operator.id, { upcoming: ['b1', 'b3'], started: [] });
    await s.remove.execute(s.owner, s.ids.operator.id, s.ids.owner.id);
    expect(s.transfers.moved).toEqual([{ orgId: ORG, fromMemberId: s.ids.operator.id, toMemberId: s.ids.owner.id, by: s.owner.userId }]);
    expect(await stillThere(s)).toBe(false);
  });

  it('a replacement who can’t take them all: nothing is removed', async () => {
    const s = setup();
    s.transfers.jobs.set(s.ids.operator.id, { upcoming: ['b1'], started: [] });
    s.transfers.refuse = new RuleViolationError('REPLACEMENT_UNAVAILABLE', 'No', { bookingIds: ['b1'] });
    expect(await codeOf(s.remove.execute(s.owner, s.ids.operator.id, s.ids.owner.id))).toMatchObject({ code: 'REPLACEMENT_UNAVAILABLE' });
    expect(await stillThere(s)).toBe(true);
  });

  it('a member without jobs is removed as before; a replacement named then is ignored', async () => {
    const s = setup();
    await s.remove.execute(s.owner, s.ids.operator.id, s.ids.owner.id);
    expect(s.transfers.moved).toEqual([]);
    expect(await stillThere(s)).toBe(false);
  });

  it('no longer taking jobs (role change, Takes jobs off) while holding jobs: BOOKINGS_NEED_MEMBER until they are reassigned', async () => {
    const s = setup();
    s.transfers.jobs.set(s.ids.operator.id, { upcoming: ['b1'], started: [] });
    expect(await codeOf(s.changeRole.execute(s.owner, s.ids.operator.id, { role: 'admin' }))).toEqual({ code: 'BOOKINGS_NEED_MEMBER', details: { bookingIds: ['b1'] } });
    s.transfers.jobs.set(s.ids.owner.id, { upcoming: [], started: ['b2'] });
    expect(await codeOf(s.takesJobs.execute(s.owner, s.ids.owner.id, { takesJobs: false }))).toEqual({ code: 'BOOKINGS_NEED_MEMBER', details: { bookingIds: ['b2'] } });
  });
});

describe('Job lines in the activity log (6.4: OperatorAssigned)', () => {
  const assigned = (s: ReturnType<typeof setup>, previousMemberId: string | null) => ({
    orgId: ORG,
    bookingId: id(700),
    memberId: s.ids.operator.id,
    previousMemberId,
    assignedBy: s.ids.admin.userId,
  });

  it('job assigned for the new member, job unassigned for whoever had it; the Jobs filter shows only these', async () => {
    const s = setup();
    await s.jobActivity.execute(assigned(s, s.ids.owner.id), T0);
    s.names.names.set(s.ids.admin.userId, 'Rina');
    expect(await s.activity.execute(s.owner, s.ids.operator.id, 'jobs')).toEqual([
      expect.objectContaining({ kind: 'job_assigned', category: 'job', bookingId: id(700), actorId: s.ids.admin.userId, actorName: 'Rina', at: T0.toISOString() }),
    ]);
    expect(await s.activity.execute(s.owner, s.ids.owner.id, 'jobs')).toMatchObject([{ kind: 'job_unassigned', bookingId: id(700) }]);
    expect(await s.activity.execute(s.owner, s.ids.operator.id, 'account')).toEqual([]);
  });

  it('delivered twice (at least once), written once; no unassigned line for a first assignment', async () => {
    const s = setup();
    await s.jobActivity.execute(assigned(s, null), T0);
    await s.jobActivity.execute(assigned(s, null), T0);
    expect(await s.activity.execute(s.owner, s.ids.operator.id, 'all')).toHaveLength(1);
    expect(await s.activity.execute(s.owner, s.ids.owner.id, 'all')).toEqual([]);
  });
});

describe('Job steps in the activity log (8.2: trip started, job started, evidence added)', () => {
  const step = (s: ReturnType<typeof setup>, kind: JobStep, actorId = s.ids.operator.userId) => ({ orgId: ORG, bookingId: id(700), actorId, kind });

  it('each step goes in the log of the member who did it, as a job line', async () => {
    const s = setup();
    await s.jobSteps.execute(step(s, 'trip_started'), T0);
    await s.jobSteps.execute(step(s, 'job_started'), new Date(T0.getTime() + 60_000));
    await s.jobSteps.execute(step(s, 'evidence_added'), new Date(T0.getTime() + 120_000));
    await s.jobSteps.execute(step(s, 'finished'), new Date(T0.getTime() + 180_000));
    expect((await s.activity.execute(s.owner, s.ids.operator.id, 'jobs')).map((l) => [l.kind, l.category, l.actorId, l.bookingId])).toEqual([
      ['finished', 'job', s.ids.operator.userId, id(700)],
      ['evidence_added', 'job', s.ids.operator.userId, id(700)],
      ['job_started', 'job', s.ids.operator.userId, id(700)],
      ['trip_started', 'job', s.ids.operator.userId, id(700)],
    ]);
  });

  it('delivered twice, written once; someone not in the team is skipped', async () => {
    const s = setup();
    await s.jobSteps.execute(step(s, 'trip_started'), T0);
    await s.jobSteps.execute(step(s, 'trip_started'), T0);
    await s.jobSteps.execute(step(s, 'trip_started', id(999)), T0);
    expect(await s.activity.execute(s.owner, s.ids.operator.id, 'all')).toHaveLength(1);
  });

  it('maps a status change to its step: On the way, On progress and Finished by a member; anything else is no line', async () => {
    expect(RecordJobStepUseCase.stepOf({ to: 'on_the_way', actorKind: 'member' })).toBe('trip_started');
    expect(RecordJobStepUseCase.stepOf({ to: 'on_progress', actorKind: 'member' })).toBe('job_started');
    expect(RecordJobStepUseCase.stepOf({ to: 'finished', actorKind: 'member' })).toBe('finished');
    expect(RecordJobStepUseCase.stepOf({ to: 'booked', actorKind: 'member' })).toBeNull();
    expect(RecordJobStepUseCase.stepOf({ to: 'on_the_way', actorKind: 'system' })).toBeNull();
  });
});
