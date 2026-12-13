/**
 * A member's jobs, for removing them from the team (roadmap 6.4), without providers importing
 * dispatch (which imports providers). The dispatch module fills it in.
 */
export interface JobTransfers {
  /** The member's jobs: `started` (On the way, On progress) block removal; `upcoming` (Booked) need a replacement. */
  jobsOf(orgId: string, memberId: string): Promise<{ upcoming: string[]; started: string[] }>;
  /**
   * Moves all of a member's upcoming jobs to one replacement, inside the caller's unit of work:
   * REPLACEMENT_UNAVAILABLE (`details.bookingIds`) when the replacement can't take one of them.
   */
  transfer(input: { orgId: string; fromMemberId: string; toMemberId: string; by: string }): Promise<string[]>;
}

export const JOB_TRANSFERS = Symbol('JobTransfers');
