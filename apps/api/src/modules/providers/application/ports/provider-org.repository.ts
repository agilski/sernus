import type { MemberProps, ProviderOrg } from '../../domain/provider-org.js';

export interface ProviderOrgRepository {
  /**
   * Saves a new business and its Owner membership together. Returns false, saving nothing, when
   * the user became an active member somewhere meanwhile (one team per staff account).
   */
  start(org: ProviderOrg, owner: MemberProps): Promise<boolean>;
  get(orgId: string): Promise<ProviderOrg | null>;
}

export const PROVIDER_ORG_REPOSITORY = Symbol('ProviderOrgRepository');
