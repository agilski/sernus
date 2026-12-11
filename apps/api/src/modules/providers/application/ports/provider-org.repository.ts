import type { MemberProps, ProviderOrg } from '../../domain/provider-org.js';

export interface ProviderOrgRepository {
  /**
   * Saves a new business and its Owner membership together. Returns false, saving nothing, when
   * the user became an active member somewhere meanwhile (one team per staff account).
   */
  start(org: ProviderOrg, owner: MemberProps): Promise<boolean>;
  get(orgId: string): Promise<ProviderOrg | null>;
  /**
   * Saves the business and its setup data if nobody saved it since it was loaded (its `version`),
   * bumping the version. Returns false, saving nothing, when someone did.
   */
  save(org: ProviderOrg): Promise<boolean>;
  /** Active members of the business (step 9 counts as done with more than the Owner). */
  countMembers(orgId: string): Promise<number>;
}

export const PROVIDER_ORG_REPOSITORY = Symbol('ProviderOrgRepository');
