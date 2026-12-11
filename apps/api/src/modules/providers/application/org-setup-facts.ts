import { Inject, Injectable } from '@nestjs/common';
import type { SetupStepKey } from '@sernus/contracts';
import { PROVIDER_ORG_REPOSITORY, type ProviderOrgRepository } from './ports/provider-org.repository.js';
import type { SetupFacts } from './ports/setup-facts.port.js';

/** Each step's facts from the business's own data, read fresh every time. */
@Injectable()
export class OrgSetupFacts implements SetupFacts {
  constructor(@Inject(PROVIDER_ORG_REPOSITORY) private readonly orgs: ProviderOrgRepository) {}

  async of(orgId: string): Promise<Record<SetupStepKey, boolean>> {
    const org = await this.orgs.get(orgId);
    const own = org?.setupFacts();
    return {
      business_basics: own?.business_basics ?? false,
      location: own?.location ?? false,
      // Services and prices come with roadmap 3.4 (the catalog module's listings).
      services: false,
      payment: own?.payment ?? false,
      owner_id: own?.owner_id ?? false,
      photos: own?.photos ?? false,
      working_hours: own?.working_hours ?? false,
      online_links: own?.online_links ?? false,
      team: (await this.orgs.countMembers(orgId)) > 1,
    };
  }
}
