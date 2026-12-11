import type { ProviderMemberRole, SetupStepKey } from '@sernus/contracts';
import type { MembershipLookup } from '../../src/shared/application/access/membership-lookup.port.js';
import type { ProviderOrgRepository } from '../../src/modules/providers/application/ports/provider-org.repository.js';
import type { SetupFacts } from '../../src/modules/providers/application/ports/setup-facts.port.js';
import { ProviderOrg, type MemberProps } from '../../src/modules/providers/domain/provider-org.js';

/** Businesses and memberships in memory; also the membership lookup the member guard uses. */
export class InMemoryProviderOrgs implements ProviderOrgRepository, MembershipLookup {
  readonly orgs = new Map<string, ProviderOrg>();
  readonly members: MemberProps[] = [];

  async start(org: ProviderOrg, owner: MemberProps) {
    if (await this.findActive(owner.userId)) return false;
    this.orgs.set(org.id, org);
    this.members.push({ ...owner });
    return true;
  }

  async get(orgId: string) {
    return this.orgs.get(orgId) ?? null;
  }

  async findActive(userId: string): Promise<{ orgId: string; role: ProviderMemberRole } | null> {
    const member = this.members.find((m) => m.userId === userId && m.removedAt === null);
    return member ? { orgId: member.orgId, role: member.role } : null;
  }
}

/** Every step undone unless set. */
export class FakeSetupFacts implements SetupFacts {
  readonly done = new Set<SetupStepKey>();

  async of() {
    const keys: SetupStepKey[] = ['business_basics', 'location', 'services', 'payment', 'owner_id', 'working_hours', 'photos', 'online_links', 'team'];
    return Object.fromEntries(keys.map((key) => [key, this.done.has(key)])) as Record<SetupStepKey, boolean>;
  }
}
