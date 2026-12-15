import { z } from 'zod';
import { Id, UtcTimestamp } from './common.js';
import { LocalDate } from './providers.js';
import { ProviderMemberRole } from './roles.js';

/**
 * Team and invites (roadmap 3.6, Figma P06 and P10). People join a provider only by invite: an
 * Admin or the Owner creates a single-use invite, valid 7 days, with the role. It has two secrets:
 * a link token for the shared link (`https://sernus.com/j#<token>`) and a 6-character code to type.
 * A business has one Owner.
 */

/** No I, O, 0 or 1, so a code read aloud or typed can't be mistaken. */
export const INVITE_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const INVITE_CODE_LENGTH = 6;
export const INVITE_TTL_DAYS = 7;

/** Typed in any case, stored and shown upper case. */
export const InviteCode = z
  .string()
  .trim()
  .transform((code) => code.toUpperCase())
  .pipe(z.string().regex(/^[A-HJ-NP-Z2-9]{6}$/, 'A 6-character invite code'));
export type InviteCode = z.infer<typeof InviteCode>;

export const INVITE_LINK_TOKEN_LENGTH = 22;

/**
 * The secret in the invite link, after `#` so it never reaches a server log: 16 random bytes
 * (128 bits) as base64url. Too long to guess, so link lookups skip the wrong-code budget that
 * typed codes share, and keep working while typed codes are paused.
 */
export const InviteLinkToken = z.string().regex(/^[A-Za-z0-9_-]{22}$/, 'A 22-character invite link token');
export type InviteLinkToken = z.infer<typeof InviteLinkToken>;

/** The roles an invite or a role change can give: the Owner is the one who started the business. */
export const InvitableRole = ProviderMemberRole.exclude(['owner']);
export type InvitableRole = z.infer<typeof InvitableRole>;

export const CreateInviteRequest = z.object({ role: InvitableRole });
export type CreateInviteRequest = z.infer<typeof CreateInviteRequest>;

export const InviteStatus = z.enum(['pending', 'expired', 'revoked', 'used']);
export type InviteStatus = z.infer<typeof InviteStatus>;

/** An invite on the Team page (P06 Invited). */
export const ProviderInvite = z.object({
  id: Id,
  role: InvitableRole,
  status: InviteStatus,
  /** While pending, to copy or share again, for whoever may manage invites of this role; null otherwise. */
  code: InviteCode.nullable(),
  /** Same rule as `code`. Clients build the link: `https://sernus.com/j#<linkToken>`. */
  linkToken: InviteLinkToken.nullable(),
  createdBy: Id,
  createdByName: z.string().nullable(),
  createdAt: UtcTimestamp,
  expiresAt: UtcTimestamp,
});
export type ProviderInvite = z.infer<typeof ProviderInvite>;

/** What the invite screen shows before joining (P10 Join Team, Invite expired). */
export const InvitePreview = z.object({
  businessName: z.string().nullable(),
  role: InvitableRole,
  inviterName: z.string().nullable(),
  status: InviteStatus,
  expiresAt: UtcTimestamp,
});
export type InvitePreview = z.infer<typeof InvitePreview>;

/** An invite's secret: the link token (from the link) or the code (typed). Exactly one. */
export const InviteSecret = z.union([z.strictObject({ token: InviteLinkToken }), z.strictObject({ code: InviteCode })]);
export type InviteSecret = z.infer<typeof InviteSecret>;

/** The invite screen before joining (public). */
export const InvitePreviewRequest = InviteSecret;
export type InvitePreviewRequest = InviteSecret;

/** A staff account in no team joins with the link token or the code. */
export const JoinTeamRequest = InviteSecret;
export type JoinTeamRequest = InviteSecret;

export const ProviderMemberStatus = z.enum(['active', 'on_leave']);
export type ProviderMemberStatus = z.infer<typeof ProviderMemberStatus>;

/** A row of the Team page. */
export const TeamMember = z.object({
  id: Id,
  userId: Id,
  /** Null once the account is deleted. */
  name: z.string().nullable(),
  role: ProviderMemberRole,
  status: ProviderMemberStatus,
  joinedAt: UtcTimestamp,
  /** The caller's own row. */
  isYou: z.boolean(),
  /** Customers can book their time: always for Operators; the Owner and Admins by the Takes jobs switch. */
  takesJobs: z.boolean(),
});
export type TeamMember = z.infer<typeof TeamMember>;

/** The Owner changes an Admin or Operator's role (TM-07). */
export const ChangeRoleRequest = z.object({ role: InvitableRole });
export type ChangeRoleRequest = z.infer<typeof ChangeRoleRequest>;

/** The Owner sets it for themselves or an Admin; an Admin for themselves (Operators always take jobs). */
export const TakesJobsRequest = z.strictObject({ takesJobs: z.boolean() });
export type TakesJobsRequest = z.infer<typeof TakesJobsRequest>;

/** Account events, and job events: assigned and taken off a job (6.4); trip started, job started and evidence added (8.2); finished comes with 9.1. */
export const MemberActivityKind = z.enum([
  'joined',
  'role_changed',
  'removed',
  'days_off_set',
  'days_off_cancelled',
  'job_assigned',
  'job_unassigned',
  'trip_started',
  'job_started',
  'evidence_added',
  'finished',
]);
export type MemberActivityKind = z.infer<typeof MemberActivityKind>;

export const ActivityFilter = z.object({ filter: z.enum(['all', 'jobs', 'account']).default('all') });
export type ActivityFilter = z.infer<typeof ActivityFilter>;

/** A line of a member's activity log (P06 Activity log), newest first. */
export const MemberActivity = z.object({
  id: Id,
  kind: MemberActivityKind,
  category: z.enum(['account', 'job']),
  /** Who did it (the inviter for joined, whoever changed the role or removed). */
  actorId: Id.nullable(),
  actorName: z.string().nullable(),
  /** Joined: the role joined with; role changed: the new role. */
  role: ProviderMemberRole.nullable(),
  /** Role changed: the role before. */
  previousRole: ProviderMemberRole.nullable(),
  /** Days off set or cancelled: those dates. */
  dates: z.array(LocalDate).nullable(),
  /** Job lines: the booking. */
  bookingId: Id.nullable(),
  at: UtcTimestamp,
});
export type MemberActivity = z.infer<typeof MemberActivity>;

/** Removing a member with upcoming jobs: the one member who takes all of them (`REPLACEMENT_NEEDED` without one). */
export const RemoveMemberQuery = z.strictObject({ replacementMemberId: Id.optional() });
export type RemoveMemberQuery = z.infer<typeof RemoveMemberQuery>;

/** `error.code` values from the team and invite routes. */
export const TeamErrorCode = z.enum([
  /** Removal, role change or Takes jobs off would leave held bookings with nobody (`details.bookingIds`). */
  'BOOKINGS_NEED_MEMBER',
  /** The member has upcoming jobs: name one replacement for all of them (`details.bookingIds`). */
  'REPLACEMENT_NEEDED',
  /** The replacement isn't free for every one of those jobs (`details.bookingIds`: the ones they can't take). */
  'REPLACEMENT_UNAVAILABLE',
  /** The member has a job On the way or On progress: remove them once it is finished (`details.bookingIds`). */
  'MEMBER_ON_JOB',
  'INVITE_EXPIRED',
  'INVITE_USED',
  'INVITE_REVOKED',
  /** Revoke: only a pending invite. Resend: only an expired one. */
  'INVITE_NOT_PENDING',
  'INVITE_NOT_EXPIRED',
  /** The Owner can't leave, be removed or change role (one Owner per business). */
  'OWNER_STAYS',
  /** A member can't remove themselves or change their own role. */
  'NOT_YOURSELF',
  /** Too many pending invites for the business. */
  'TOO_MANY_INVITES',
  /** 429: too many wrong codes were tried lately (from anyone); preview and join pause for up to an hour. */
  'INVITE_LOOKUPS_PAUSED',
]);
export type TeamErrorCode = z.infer<typeof TeamErrorCode>;

/** At most this many pending invites per business. */
export const MAX_PENDING_INVITES = 20;
