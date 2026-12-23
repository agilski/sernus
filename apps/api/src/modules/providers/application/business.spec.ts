import type { AuthUser } from '../../../shared/application/auth-user.js';
import { policyFor } from '../../../shared/application/access/provider-policy.js';
import { RuleViolationError } from '../../../shared/domain/errors.js';
import { FakeClock } from '../../../../test/fakes/identity.fakes.js';
import { FakeSetupFacts, InMemoryProviderOrgs } from '../../../../test/fakes/providers.fakes.js';
import { ProviderOrg } from '../domain/provider-org.js';
import { GetBusinessUseCase, GetSetupChecklistUseCase, StartBusinessUseCase } from './business.use-case.js';

const T0 = new Date('2026-12-11T03:00:00.000Z');
const owner: AuthUser = { userId: '0193a1b2-0000-7000-8000-000000000001', kind: 'staff', sessionId: 's1' };

const setup = () => {
  const orgs = new InMemoryProviderOrgs();
  const facts = new FakeSetupFacts();
  return {
    orgs,
    facts,
    start: new StartBusinessUseCase(orgs, orgs, new FakeClock(T0)),
    get: new GetBusinessUseCase(orgs),
    checklist: new GetSetupChecklistUseCase(orgs, facts, orgs),
  };
};
const asMember = async (orgs: InMemoryProviderOrgs, userId: string) => {
  const m = (await orgs.findActive(userId))!;
  return { userId, ...m, policy: policyFor({ userId, ...m }) };
};

describe('Start a business (OB-01)', () => {
  it('makes a draft with the caller as Owner', async () => {
    const { start, orgs } = setup();
    const business = await start.execute(owner);
    expect(business).toEqual({ id: expect.any(String), name: null, status: 'draft', categoryId: null, role: 'owner', suspension: null });
    expect(await orgs.findActive(owner.userId)).toEqual({ orgId: business.id, role: 'owner' });
  });

  it('refuses a staff account already in a team (one team at a time)', async () => {
    const { start, orgs } = setup();
    await start.execute(owner);
    await expect(start.execute(owner)).rejects.toMatchObject({ code: 'ALREADY_IN_TEAM' });
    expect(orgs.orgs.size).toBe(1);
  });

  it('refuses the second of two starts racing (the repository says the user joined meanwhile)', async () => {
    const { orgs } = setup();
    const start = new StartBusinessUseCase({ findActive: async () => null }, orgs, new FakeClock(T0));
    await start.execute(owner);
    const error = await start.execute(owner).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RuleViolationError);
    expect(error).toMatchObject({ code: 'ALREADY_IN_TEAM' });
  });
});

describe('The business and its setup checklist', () => {
  it('shows the business with the caller’s role', async () => {
    const { start, get, orgs } = setup();
    const { id } = await start.execute(owner);
    expect(await get.execute(await asMember(orgs, owner.userId))).toMatchObject({ id, status: 'draft', role: 'owner' });
  });

  it('a suspended business: the Owner and Admins see Sernus’s reason; Operators only that it is suspended (SA-03)', async () => {
    const { start, get, orgs } = setup();
    const { id } = await start.execute(owner);
    const at = new Date('2026-12-20T03:00:00.000Z');
    orgs.orgs.set(id, ProviderOrg.restore({ ...(await orgs.get(id))!.snapshot(), status: 'suspended', suspension: { reason: 'Fake reviews', at } }));
    const member = await asMember(orgs, owner.userId);
    expect(await get.execute(member)).toMatchObject({ status: 'suspended', suspension: { reason: 'Fake reviews', at: at.toISOString() } });
    const operator = { ...member, role: 'operator' as const, policy: policyFor({ ...member, role: 'operator' }) };
    expect((await get.execute(operator)).suspension).toEqual({ reason: null, at: at.toISOString() });
  });

  it('not suspended: no suspension', async () => {
    const { start, get, orgs } = setup();
    await start.execute(owner);
    expect((await get.execute(await asMember(orgs, owner.userId))).suspension).toBeNull();
  });

  it('works the checklist out from the business’s data each time', async () => {
    const { start, checklist, facts, orgs } = setup();
    await start.execute(owner);
    const member = await asMember(orgs, owner.userId);
    expect(await checklist.execute(member)).toMatchObject({ requiredLeft: 5, canSubmit: false });
    for (const key of ['business_basics', 'location', 'services', 'payment', 'owner_id'] as const) facts.done.add(key);
    expect(await checklist.execute(member)).toMatchObject({ requiredLeft: 0, canSubmit: true });
    facts.done.delete('payment');
    expect(await checklist.execute(member)).toMatchObject({ requiredLeft: 1, canSubmit: false });
  });
});
