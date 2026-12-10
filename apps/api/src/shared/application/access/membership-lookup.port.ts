import type { ProviderMemberRole } from '@sernus/contracts';

/**
 * The provider a staff account belongs to and its role there. Implemented by the providers module,
 * which owns memberships; read on every provider request, so a removed member loses access at once.
 */
export interface MembershipLookup {
  /** The active membership of the user (a staff account is in one team at a time), or null. */
  findActive(userId: string): Promise<{ orgId: string; role: ProviderMemberRole } | null>;
}

export const MEMBERSHIP_LOOKUP = Symbol('MembershipLookup');
