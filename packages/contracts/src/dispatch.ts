import { z } from 'zod';
import { Id } from './common.js';
import { SeenVersion } from './booking.js';
import { ProviderMemberRole } from './roles.js';
import { JobCandidate } from './scheduling.js';

/** Owner or Admin: a Booked job to another operator who is free then (the booking's `version` as shown). */
export const AssignOperatorRequest = z.strictObject({ version: SeenVersion, memberId: Id });
export type AssignOperatorRequest = z.infer<typeof AssignOperatorRequest>;

/**
 * A row of the assign-operator picker (P01, also for confirm): everyone who takes jobs, with their
 * name and role; `current` marks who has the job now (their own job never counts against them).
 */
export const OperatorCandidate = JobCandidate.extend({
  memberId: Id,
  name: z.string().nullable(),
  role: ProviderMemberRole,
  current: z.boolean(),
});
export type OperatorCandidate = z.infer<typeof OperatorCandidate>;

/** `error.code` values from confirm-and-assign and reassign. */
export const DispatchErrorCode = z.enum([
  /** The member can't take it then (`details.conflicts`: on leave, all-day job, overlap, travel gap). */
  'MEMBER_UNAVAILABLE',
  /** Not a member of this team who takes jobs (Operators, the Owner, Admins with Takes jobs on). */
  'NOT_JOB_TAKER',
  /** The job is On the way or later: it stays with whoever started it. */
  'JOB_STARTED',
  /** Pinning this member would leave other held bookings with nobody free (`details.bookingIds`). */
  'BOOKINGS_NEED_MEMBER',
  /** Reassign to the member who already has it. */
  'SAME_OPERATOR',
]);
export type DispatchErrorCode = z.infer<typeof DispatchErrorCode>;

/** The picker for the booking's own time, or for the time its waiting reschedule request asks for (accepting it, 6.6). */
export const OperatorCandidatesQuery = z.strictObject({ for: z.enum(['booking', 'reschedule']).default('booking') });
export type OperatorCandidatesQuery = z.infer<typeof OperatorCandidatesQuery>;
