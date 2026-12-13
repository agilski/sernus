/** A job holding a member's time (bookings own jobs; status and details come with Phase 6). */
export interface MemberJob {
  jobId: string;
  memberId: string;
  start: Date;
  end: Date;
  allDay: boolean;
}

/**
 * Members' jobs, for the days-off check (a day with a job can't be taken off until the job is
 * reassigned) and the team schedule. Bookings fill it in Phase 6; until then there are none.
 */
export interface MemberJobs {
  /** The dates among `dates` (`YYYY-MM-DD` in `timeZone`) on which the member has a job. */
  datesWithJobs(orgId: string, memberId: string, dates: readonly string[], timeZone: string): Promise<string[]>;
  /** The jobs of these members that touch `date` in `timeZone`, by start time. */
  jobsOn(orgId: string, memberIds: readonly string[], date: string, timeZone: string): Promise<MemberJob[]>;
}

export const MEMBER_JOBS = Symbol('MemberJobs');
