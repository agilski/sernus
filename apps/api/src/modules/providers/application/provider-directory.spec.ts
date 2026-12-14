import { describe, expect, it } from 'vitest';
import { InMemoryProviderOrgs } from '../../../../test/fakes/providers.fakes.js';
import { FakeAccountNames, InMemoryTeam } from '../../../../test/fakes/team.fakes.js';
import { ProviderOrg } from '../domain/provider-org.js';
import { ProviderDirectory } from './provider-directory.js';
import { TeamRoster } from './team-roster.js';

const ORG = '0190a000-0000-7000-8000-0000000000aa';
const OWNER = '0190a000-0000-7000-8000-000000000901';
const T0 = new Date('2026-12-11T03:00:00.000Z');

const setup = () => {
  const orgs = new InMemoryProviderOrgs();
  const { org, owner } = ProviderOrg.start({ orgId: ORG, memberId: '0190a000-0000-7000-8000-000000000a01', userId: OWNER, now: T0 });
  orgs.orgs.set(ORG, ProviderOrg.restore({ ...org.snapshot(), name: 'Dingin AC', timeZone: 'Asia/Makassar' }));
  orgs.members.push(owner);
  return { orgs, owner };
};

describe('What booking reads about businesses and teams (roadmap 6.7)', () => {
  it('ProviderDirectory: each business’s name and time zone; unknown ones left out', async () => {
    const { orgs } = setup();
    expect(await new ProviderDirectory(orgs).summariesOf([ORG, '0190a000-0000-7000-8000-0000000000bb'])).toEqual(new Map([[ORG, { name: 'Dingin AC', timeZone: 'Asia/Makassar' }]]));
  });

  it('ProviderDirectory.categoryOf: the business’s category id, null for an unknown business', async () => {
    const { orgs } = setup();
    const CATEGORY = '0190a000-0000-7000-8000-0000000000c7';
    orgs.orgs.set(ORG, ProviderOrg.restore({ ...orgs.orgs.get(ORG)!.snapshot(), categoryId: CATEGORY }));
    const directory = new ProviderDirectory(orgs);
    expect(await directory.categoryOf(ORG)).toBe(CATEGORY);
    expect(await directory.categoryOf('0190a000-0000-7000-8000-0000000000bb')).toBeNull();
  });

  it('TeamRoster.memberIdOf: a user’s active membership id in this team, else null', async () => {
    const { orgs, owner } = setup();
    const roster = new TeamRoster(new InMemoryTeam(orgs), new FakeAccountNames());
    expect(await roster.memberIdOf(ORG, OWNER)).toBe(owner.id);
    expect(await roster.memberIdOf(ORG, '0190a000-0000-7000-8000-000000000999')).toBeNull();
  });

  it('TeamRoster.userIdOf: the account of an active member of this team, else null (chat, roadmap 7.2)', async () => {
    const { orgs, owner } = setup();
    const roster = new TeamRoster(new InMemoryTeam(orgs), new FakeAccountNames());
    expect(await roster.userIdOf(ORG, owner.id)).toBe(OWNER);
    expect(await roster.userIdOf('0190a000-0000-7000-8000-0000000000bb', owner.id)).toBeNull();
    expect(await roster.userIdOf(ORG, '0190a000-0000-7000-8000-000000000999')).toBeNull();
  });

  it('ProviderDirectory.isLive: only a live business takes questions (chat, roadmap 7.2)', async () => {
    const { orgs } = setup();
    const directory = new ProviderDirectory(orgs);
    expect(await directory.isLive(ORG)).toBe(false);
    orgs.orgs.set(ORG, ProviderOrg.restore({ ...orgs.orgs.get(ORG)!.snapshot(), status: 'live' }));
    expect(await directory.isLive(ORG)).toBe(true);
    expect(await directory.isLive('0190a000-0000-7000-8000-0000000000bb')).toBe(false);
  });
});
