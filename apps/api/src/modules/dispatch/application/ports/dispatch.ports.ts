import type { BookingStatus, JobCandidate, ProviderMemberRole, RescheduleResult } from '@sernus/contracts';
import type { MemberContext } from '../../../../shared/application/access/provider-policy.js';
import type { Assignment, AssignmentEndReason } from '../../domain/assignment.js';

/** Assignments with their outbox events, joining the caller's unit of work. */
export interface AssignmentRepository {
  /** The booking's active operator assignment, if any. */
  activeFor(bookingId: string): Promise<Assignment | null>;
  /** Writes a new assignment and ends the one it replaces (if any), with the events. */
  save(assignment: Assignment, ended: Assignment | null): Promise<void>;
  /** The bookings this member has an active assignment on. */
  activeOf(orgId: string, memberId: string): Promise<string[]>;
  /** Each booking's operator: the active assignment, else the one that ended with the booking. */
  operatorsOf(bookingIds: readonly string[]): Promise<Map<string, string>>;
  /** Bookings the member has (active) or had when the booking ended, ended since `since`. */
  jobsOf(orgId: string, memberId: string, since: Date): Promise<string[]>;
  /** Ends the booking's active assignments; false when there were none. */
  endActive(bookingId: string, reason: AssignmentEndReason, now: Date): Promise<boolean>;
}
export const ASSIGNMENT_REPOSITORY = Symbol('AssignmentRepository');

/** A booking as dispatch sees it (booking's BookingJobs). */
export interface DispatchJob {
  id: string;
  orgId: string;
  status: BookingStatus;
  version: number;
  startsAt: Date;
  endsAt: Date;
  allDay: boolean;
  /** The time a waiting reschedule request asks for, if one waits. */
  reschedule: JobTime | null;
}

/** A booking's time as the booking module keeps it. */
export interface JobTime {
  startsAt: Date;
  endsAt: Date;
  allDay: boolean;
}

/** The booking module: reading bookings, and confirming one (or accepting its reschedule) with a step that pins the operator. */
export interface DispatchBookings {
  job(bookingId: string, orgId: string, seenVersion?: number): Promise<DispatchJob>;
  statuses(bookingIds: readonly string[]): Promise<Map<string, BookingStatus>>;
  confirm(member: MemberContext, bookingId: string, version: number, pin: () => Promise<void>): Promise<{ id: string; status: BookingStatus; version: number }>;
  /** Accepts the waiting reschedule request; `pin` gets the new time after the booking is saved. */
  acceptReschedule(member: MemberContext, bookingId: string, version: number, pin: (orgId: string, time: JobTime) => Promise<void>): Promise<RescheduleResult>;
}
export const DISPATCH_BOOKINGS = Symbol('DispatchBookings');

/** Pinning a held booking to a member: who had it, or why not (scheduling's SlotHolds.assign). */
export type PinResult =
  | { result: 'assigned'; previousMemberId: string | null }
  | { result: 'unavailable'; conflicts: JobCandidate['conflicts'] }
  | { result: 'not_job_taker' }
  | { result: 'stranded'; bookingIds: string[] }
  | { result: 'no_hold' };

/** Moving a held booking to a new time with its member (scheduling's SlotHolds.move). */
export type MoveResult =
  | { result: 'moved' | 'taken' | 'not_offered' | 'no_hold' }
  | { result: 'unavailable'; conflicts: JobCandidate['conflicts'] }
  | { result: 'not_job_taker' }
  | { result: 'stranded'; bookingIds: string[] };

/** Scheduling: the slot hold carries who does the job, and who is free for it. */
export interface DispatchSlots {
  assign(bookingId: string, memberId: string): Promise<PinResult>;
  move(bookingId: string, orgId: string, time: JobTime, memberId: string): Promise<MoveResult>;
  candidates(orgId: string, job: { start: Date; end: Date; allDay: boolean; jobId: string }): Promise<JobCandidate[] | null>;
}
export const DISPATCH_SLOTS = Symbol('DispatchSlots');

/** Providers: the team's names and roles for the picker. */
export interface DispatchTeam {
  members(orgId: string): Promise<{ memberId: string; name: string | null; role: ProviderMemberRole }[]>;
}
export const DISPATCH_TEAM = Symbol('DispatchTeam');
