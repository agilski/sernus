import type { ActivityRecord, Member, TeamMemberProps } from '../../domain/member.js';

export interface TeamRepository {
  /** Active members (removed ones left out). */
  listActive(orgId: string): Promise<TeamMemberProps[]>;
  /** An active member of the business (never another business's). */
  get(orgId: string, memberId: string): Promise<Member | null>;
  /** Whether the business has (or had) this member: a removed member's log stays readable. */
  exists(orgId: string, memberId: string): Promise<boolean>;
  /**
   * Saves a role change or removal, with its activity lines and events, only if the member is
   * still active with the role it was loaded with (`loadedRole`). False, saving nothing, otherwise.
   */
  save(member: Member, loadedRole: TeamMemberProps['role']): Promise<boolean>;
  /** The member's activity, newest first. */
  activity(orgId: string, memberId: string): Promise<(ActivityRecord & { id: string })[]>;
}

export const TEAM_REPOSITORY = Symbol('TeamRepository');
