import type { ProviderOrgStatus } from '@sernus/contracts';
import type { AdminAuditRecord } from '../../../../shared/application/admin-audit.port.js';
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
   * bumping the version. In the same transaction: its events go to the outbox, review events to
   * the review history, and `audit` (a Sernus admin's decision) to the admin log. Returns false,
   * saving nothing, when someone saved it first.
   */
  save(org: ProviderOrg, audit?: readonly AdminAuditRecord[]): Promise<boolean>;
  /** Active members of the business (step 9 counts as done with more than the Owner). */
  countMembers(orgId: string): Promise<number>;
  /** The active Owner's user id. */
  ownerOf(orgId: string): Promise<string | null>;
  /**
   * For the Sernus admin: businesses in these statuses (all when null), the oldest submission
   * first, then the newest business; at most `limit`.
   */
  list(statuses: readonly ProviderOrgStatus[] | null, limit: number): Promise<ProviderOrg[]>;
  /** Businesses first approved before `cutoff` that still hold a KTP. */
  withOwnerIdApprovedBefore(cutoff: Date): Promise<string[]>;
}

export const PROVIDER_ORG_REPOSITORY = Symbol('ProviderOrgRepository');
