import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { ListingOwners } from '../../catalog/application/ports/listing-owners.js';
import { PROVIDER_ORG_REPOSITORY, type ProviderOrgRepository } from '../application/ports/provider-org.repository.js';

/** Tells the catalog each business's category and whether it can change (for its services). */
@Injectable()
export class ListingOwnerSource implements OnModuleInit {
  constructor(
    private readonly owners: ListingOwners,
    @Inject(PROVIDER_ORG_REPOSITORY) private readonly orgs: ProviderOrgRepository,
  ) {}

  onModuleInit() {
    this.owners.use({
      businessOf: async (orgId) => {
        const org = await this.orgs.get(orgId);
        return org ? { categoryId: org.categoryId, editable: org.isEditable } : null;
      },
    });
  }
}
