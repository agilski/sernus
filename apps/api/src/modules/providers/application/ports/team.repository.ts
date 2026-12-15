import type { InvitableRole, MemberActivityKind } from '@sernus/contracts';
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
  /**
   * Job lines: job_assigned and job_unassigned from dispatch's OperatorAssigned; trip_started, job_started, finished and
   * evidence_added from booking's steps. Delivered at least
   * once: a line already written (same member, booking, kind and time) is skipped.
   */
  recordJobLines(lines: readonly JobLine[]): Promise<void>;
  /** The member's activity, newest first. */
  activity(orgId: string, memberId: string): Promise<ActivityLine[]>;
}

/** A saved activity line: a member change, days off set or cancelled (with their dates), or a job assigned or taken away (with the booking). */
export type ActivityLine = Omit<ActivityRecord, 'kind'> & { id: string; kind: MemberActivityKind; dates: string[] | null; bookingId: string | null };

/** A step a member took on their job (8.2). Finished arrives with 9.1. */
export type JobStep = 'trip_started' | 'job_started' | 'evidence_added' | 'finished';

export interface JobLine {
  orgId: string;
  memberId: string;
  kind: 'job_assigned' | 'job_unassigned' | JobStep;
  /** Who did it: for an assignment the Owner or Admin who assigned; for a step the member who did it. */
  actorId: string;
  bookingId: string;
  at: Date;
}

/** Pending invites to revoke with a removal or role change: the roles whose codes the member no longer may see. */
export interface InviteRevocation {
  roles: readonly InvitableRole[];
  at: Date;
}

export const TEAM_REPOSITORY = Symbol('TeamRepository');
