import type { InvitableRole } from '@sernus/contracts';
import type { ActivityRecord, Member, TeamMemberProps } from '../../domain/member.js';

export interface TeamRepository {
  /** Active members (removed ones left out). */
  listActive(orgId: string): Promise<TeamMemberProps[]>;
  /** An active member of the business (never another business's). */
  get(orgId: string, memberId: string): Promise<Member | null>;
  /** Whether the business has (or had) this member: a removed member's log stays readable. */
  exists(orgId: string, memberId: string): Promise<boolean>;
  /**
   * Saves a role change, removal or Takes jobs switch, with its activity lines and events, only if the member is
   * still active with the role it was loaded with (`loadedRole`). False, saving nothing, otherwise.
   * In the same transaction, revokes the business's pending invites for `revoke.roles`.
   */
  save(member: Member, loadedRole: TeamMemberProps['role'], revoke: InviteRevocation): Promise<boolean>;
  /** The member's activity, newest first. */
  activity(orgId: string, memberId: string): Promise<(ActivityRecord & { id: string })[]>;
}

/** Pending invites to revoke with a removal or role change: the roles whose codes the member no longer may see. */
export interface InviteRevocation {
  roles: readonly InvitableRole[];
  at: Date;
}

export const TEAM_REPOSITORY = Symbol('TeamRepository');
