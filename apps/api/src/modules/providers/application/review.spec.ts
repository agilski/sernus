import type { ProviderListing, ProviderMemberRole, SetupStepKey } from '@sernus/contracts';
import { policyFor } from '../../../shared/application/access/provider-policy.js';
import { ConflictError, ForbiddenError, NotFoundError } from '../../../shared/domain/errors.js';
import { FakeClock } from '../../../../test/fakes/identity.fakes.js';
import { FakeCatalog, FakeProviderMedia, FakeSetupFacts, InMemoryProviderOrgs } from '../../../../test/fakes/providers.fakes.js';
import { FakeAccountNames } from '../../../../test/fakes/team.fakes.js';
import { ProviderOrg, type ProviderOrgProps } from '../domain/provider-org.js';
import { GetSetupChecklistUseCase } from './business.use-case.js';
import {
  ApproveProviderUseCase,
  ForgetOwnerIdsUseCase,
  GetProviderReviewUseCase,
  ListProvidersUseCase,
  RejectProviderUseCase,
  ReopenProviderUseCase,
  ReinstateProviderUseCase,
  RequestChangesUseCase,
  SubmitForReviewUseCase,
  SuspendProviderUseCase,
} from './review.use-case.js';

const T0 = new Date('2026-12-11T03:00:00.000Z');
const DAY = 24 * 60 * 60 * 1000;
const id = (n: number) => `0193a1b2-0000-7000-8000-${String(n).padStart(12, '0')}`;
const ORG = id(1);
const users: Record<ProviderMemberRole, string> = { owner: id(901), admin: id(902), operator: id(903) };
const sernus = { userId: id(990) };
const REQUIRED: SetupStepKey[] = ['business_basics', 'location', 'services', 'payment', 'owner_id'];
const changes = { steps: [{ step: 'photos' as const, note: 'Use a photo of your shop' }], note: 'Almost there' };

const setup = () => {
  const orgs = new InMemoryProviderOrgs();
  const clock = new FakeClock(T0);
  const facts = new FakeSetupFacts();
  const catalog = new FakeCatalog();
  const media = new FakeProviderMedia();
  const business = (n: number, change: Partial<ProviderOrgProps> = {}) => {
    const { org, owner } = ProviderOrg.start({ orgId: id(n), memberId: id(n + 100), userId: n === 1 ? users.owner : id(n + 200), now: T0 });
    orgs.orgs.set(org.id, ProviderOrg.restore({ ...org.snapshot(), name: `Business ${n}`, ...change }));
    orgs.members.push(owner);
    return org.id;
  };
  business(1);
  const as = (role: ProviderMemberRole) => {
    const context = { userId: users[role], orgId: ORG, role };
    return { ...context, policy: policyFor(context) };
  };
  const names = new FakeAccountNames();
  names.names.set(users.owner, 'Budi Santoso');
  const review = new GetProviderReviewUseCase(orgs, orgs, catalog, names);
  return {
    orgs,
    clock,
    facts,
    catalog,
    media,
    business,
    as,
    review,
    submit: new SubmitForReviewUseCase(orgs, facts, clock),
    checklist: new GetSetupChecklistUseCase(orgs, facts, orgs),
    list: new ListProvidersUseCase(orgs),
    approve: new ApproveProviderUseCase(orgs, clock, review),
    requestChanges: new RequestChangesUseCase(orgs, clock, review),
    reject: new RejectProviderUseCase(orgs, clock, review),
    reopen: new ReopenProviderUseCase(orgs, clock, review),
    suspend: new SuspendProviderUseCase(orgs, clock, review),
    reinstate: new ReinstateProviderUseCase(orgs, clock, review),
    forget: new ForgetOwnerIdsUseCase(orgs, media, clock),
  };
};

const submitted = async () => {
  const s = setup();
  for (const step of REQUIRED) s.facts.done.add(step);
  await s.submit.execute(s.as('owner'));
  return s;
};

describe('Submit for review (OB-06)', () => {
  it('the Owner submits a ready business: in review, nothing left to submit', async () => {
    const s = await submitted();
    expect((await s.orgs.get(ORG))?.status).toBe('in_review');
    const checklist = await s.checklist.execute(s.as('owner'));
    expect(checklist).toMatchObject({ requiredLeft: 0, canSubmit: false, review: null });
    expect(s.orgs.reviews.map((r) => [r.action, r.actorId])).toEqual([['submitted', users.owner]]);
  });

  it('only the Owner', async () => {
    const s = setup();
    for (const step of REQUIRED) s.facts.done.add(step);
    for (const role of ['admin', 'operator'] as const) await expect(s.submit.execute(s.as(role))).rejects.toBeInstanceOf(ForbiddenError);
  });

  it('not with a required step left', async () => {
    const s = setup();
    for (const step of REQUIRED.slice(1)) s.facts.done.add(step);
    await expect(s.submit.execute(s.as('owner'))).rejects.toMatchObject({ code: 'SETUP_INCOMPLETE' });
  });
});

describe('Sernus admin: the providers list', () => {
  it('To review: in review, oldest submission first; Live; All', async () => {
    const s = setup();
    s.business(2, { status: 'in_review', submittedAt: new Date(T0.getTime() + 2 * DAY) });
    s.business(3, { status: 'in_review', submittedAt: new Date(T0.getTime() + DAY) });
    s.business(4, { status: 'live', approvedAt: T0 });
    s.business(5, { status: 'suspended', approvedAt: T0 });
    expect((await s.list.execute('to_review')).map((p) => p.id)).toEqual([id(3), id(2)]);
    expect((await s.list.execute('live')).map((p) => p.id)).toEqual([id(4)]);
    expect((await s.list.execute('suspended')).map((p) => p.id)).toEqual([id(5)]);
    expect(await s.list.execute('all')).toHaveLength(5);
    expect((await s.list.execute('to_review'))[0]).toEqual({
      id: id(3),
      name: 'Business 3',
      categoryId: null,
      areaIds: [],
      status: 'in_review',
      submittedAt: new Date(T0.getTime() + DAY).toISOString(),
      pendingPaymentMethods: 0,
    });
  });
});

describe('Sernus admin: the review detail', () => {
  it('shows what to check: profile, services, payment (account number masked), KTP, Owner, history', async () => {
    const s = await submitted();
    s.orgs.update(ORG, {
      paymentMethods: [{ id: id(50), kind: 'bank', bank: 'bca', accountNumber: '1234567890', accountHolder: 'Budi Santoso', isMain: true, review: 'approved' }],
      ownerId: { mediaId: id(60), uploadedAt: T0 },
    });
    const service = { id: id(70), serviceType: 'standard', title: 'AC cleaning' } as unknown as ProviderListing;
    s.catalog.listingsByOrg.set(ORG, [service]);
    const detail = await s.review.execute(ORG);
    expect(detail).toMatchObject({
      profile: { id: ORG, name: 'Business 1', status: 'in_review' },
      ownerUserId: users.owner,
      ownerName: 'Budi Santoso',
      services: [service],
      paymentMethods: [{ id: id(50), kind: 'bank', bank: 'bca', accountNumberLast4: '7890', accountHolder: 'Budi Santoso', isMain: true, review: 'approved' }],
      ownerId: { mediaId: id(60), uploadedAt: T0.toISOString() },
      submittedAt: T0.toISOString(),
      approvedAt: null,
    });
    expect(JSON.stringify(detail)).not.toContain('1234567890');
    expect(detail.history.map((h) => h.action)).toEqual(['submitted']);
  });

  it('404 for an unknown business', async () => {
    await expect(setup().review.execute(id(404))).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('Sernus decides', () => {
  it('approve: live, with an admin log entry (OB-07)', async () => {
    const s = await submitted();
    s.clock.advanceMinutes(DAY / 60_000);
    const detail = await s.approve.execute(sernus, ORG);
    expect(detail.profile.status).toBe('live');
    expect(detail.approvedAt).toBe(new Date(T0.getTime() + DAY).toISOString());
    expect(s.orgs.audit).toEqual([{ adminId: sernus.userId, action: 'provider.approved', targetType: 'provider', targetId: ORG, at: s.clock.now() }]);
    expect(detail.history.map((h) => [h.action, h.actorId])).toEqual([['submitted', users.owner], ['approved', sernus.userId]]);
  });

  it('ask for changes: the Owner sees the flagged steps and resubmits (OB-08)', async () => {
    const s = await submitted();
    await s.requestChanges.execute(sernus, ORG, changes);
    expect(s.orgs.audit[0]).toMatchObject({ action: 'provider.changes_requested', details: { flaggedSteps: 'photos' } });
    const checklist = await s.checklist.execute(s.as('owner'));
    expect(checklist).toMatchObject({ canSubmit: true, review: { decision: 'changes_requested', note: 'Almost there', steps: changes.steps } });
    expect(JSON.stringify(s.orgs.audit)).not.toContain('Almost there');

    await s.submit.execute(s.as('owner'));
    expect((await s.checklist.execute(s.as('owner'))).review).toBeNull();
  });

  it('reject: stays locked; the Owner sees the reason (OB-09)', async () => {
    const s = await submitted();
    await s.reject.execute(sernus, ORG, { reason: 'id_mismatch', note: null });
    expect(s.orgs.audit[0]).toMatchObject({ action: 'provider.rejected', details: { reason: 'id_mismatch' } });
    const checklist = await s.checklist.execute(s.as('owner'));
    expect(checklist).toMatchObject({ canSubmit: false, review: { decision: 'rejected', reason: 'id_mismatch' } });
    await expect(s.submit.execute(s.as('owner'))).rejects.toMatchObject({ code: 'SUBMIT_NOT_ALLOWED' });
  });

  it('support reopens a rejected business', async () => {
    const s = await submitted();
    await s.reject.execute(sernus, ORG, { reason: 'other', note: 'Copied photos' });
    const detail = await s.reopen.execute(sernus, ORG, { note: 'Use your own photos' });
    expect(detail.profile.status).toBe('changes_requested');
    expect(s.orgs.audit.map((a) => a.action)).toEqual(['provider.rejected', 'provider.reopened']);
  });

  it('two admins deciding at once: the second gets a conflict, nothing is written twice', async () => {
    const s = await submitted();
    const results = await Promise.allSettled([s.approve.execute(sernus, ORG), s.reject.execute({ userId: id(991) }, ORG, { reason: 'fake_business', note: null })]);
    expect(results.map((r) => r.status)).toEqual(['fulfilled', 'rejected']);
    expect((results[1] as PromiseRejectedResult).reason).toBeInstanceOf(ConflictError);
    expect(s.orgs.audit.map((a) => a.action)).toEqual(['provider.approved']);
    expect(s.orgs.reviews.map((r) => r.action)).toEqual(['submitted', 'approved']);
  });

  it('404 for an unknown business; NOT_IN_REVIEW when not waiting', async () => {
    const s = setup();
    await expect(s.approve.execute(sernus, id(404))).rejects.toBeInstanceOf(NotFoundError);
    await expect(s.approve.execute(sernus, ORG)).rejects.toMatchObject({ code: 'NOT_IN_REVIEW' });
    expect(s.orgs.audit).toEqual([]);
  });
});

describe('Suspension (roadmap 13.3)', () => {
  const live = async () => {
    const s = await submitted();
    await s.approve.execute(sernus, ORG);
    s.orgs.audit.length = 0;
    return s;
  };

  it('suspend with a reason, then reinstate: in the admin log (no reason there) and the review history (SA-02, SA-04)', async () => {
    const s = await live();
    const suspended = await s.suspend.execute(sernus, ORG, { reason: 'Customers paid outside Sernus' });
    expect(suspended.profile.status).toBe('suspended');
    expect(suspended.history.at(-1)).toMatchObject({ action: 'suspended', actorId: sernus.userId, note: 'Customers paid outside Sernus' });
    s.clock.advanceMinutes(60);
    const back = await s.reinstate.execute(sernus, ORG);
    expect(back.profile.status).toBe('live');
    expect(back.history.at(-1)).toMatchObject({ action: 'reinstated', note: null });
    expect(s.orgs.audit.map((a) => [a.action, a.targetId, a.details])).toEqual([
      ['provider.suspended', ORG, undefined],
      ['provider.reinstated', ORG, undefined],
    ]);
  });

  it('NOT_LIVE / NOT_SUSPENDED out of turn; 404 for an unknown business', async () => {
    const s = await submitted();
    await expect(s.suspend.execute(sernus, ORG, { reason: 'x' })).rejects.toMatchObject({ code: 'NOT_LIVE' });
    await expect(s.reinstate.execute(sernus, ORG)).rejects.toMatchObject({ code: 'NOT_SUSPENDED' });
    await expect(s.suspend.execute(sernus, id(77), { reason: 'x' })).rejects.toBeInstanceOf(NotFoundError);
  });
});

describe('KTP deletion, 30 days after approval', () => {
  it('deletes due KTPs (row and file), leaves the rest', async () => {
    const s = setup();
    const ktp = (n: number) => ({ mediaId: id(n), uploadedAt: T0 });
    s.business(2, { status: 'live', approvedAt: T0, ownerId: ktp(62) });
    s.business(3, { status: 'live', approvedAt: new Date(T0.getTime() + 2 * DAY), ownerId: ktp(63) });
    s.business(4, { status: 'in_review', ownerId: ktp(64) });
    s.clock.advanceMinutes((31 * DAY) / 60_000);
    expect(await s.forget.execute()).toBe(1);
    expect(s.media.deleted).toEqual([id(62)]);
    expect((await s.orgs.get(id(2)))?.ownerId).toBeNull();
    expect((await s.orgs.get(id(3)))?.ownerId).not.toBeNull();
    expect((await s.orgs.get(id(4)))?.ownerId).not.toBeNull();
    expect(await s.forget.execute()).toBe(0);
  });

  it('a file that fails to delete keeps its row and is tried again next run; the others still go', async () => {
    const s = setup();
    const ktp = (n: number) => ({ mediaId: id(n), uploadedAt: T0 });
    s.business(2, { status: 'live', approvedAt: T0, ownerId: ktp(62) });
    s.business(3, { status: 'live', approvedAt: T0, ownerId: ktp(63) });
    s.media.failing.add(id(62));
    s.clock.advanceMinutes((31 * DAY) / 60_000);
    expect(await s.forget.execute()).toBe(1);
    expect((await s.orgs.get(id(2)))?.ownerId).not.toBeNull();
    expect((await s.orgs.get(id(3)))?.ownerId).toBeNull();

    s.media.failing.clear();
    expect(await s.forget.execute()).toBe(1);
    expect((await s.orgs.get(id(2)))?.ownerId).toBeNull();
    expect(s.media.deleted).toEqual([id(63), id(62)]);
  });
});
