import type { ProviderMemberRole } from '@sernus/contracts';
import type { Invite } from '../../domain/invite.js';
import type { Member } from '../../domain/member.js';

/** 'inviter_changed': the inviter was removed or changed role since they were checked. */
export type CreateInviteResult = 'saved' | 'too_many' | 'code_taken' | 'inviter_changed';

/** Who creates the invite, with the role they were authorized with. */
export interface Inviter {
  userId: string;
  role: ProviderMemberRole;
}

export interface InviteRepository {
  /**
   * Saves a new invite unless the business already has `maxPending` pending ones (counted and
   * inserted under a per-business lock), or its code hash is taken (try another code), or the
   * inviter is no longer an active member with that role (checked under the same lock that
   * removals and role changes take, so an invite can't slip in after a removal revoked the rest).
   */
  create(invite: Invite, maxPending: number, now: Date, inviter: Inviter): Promise<CreateInviteResult>;
  /** Retires the expired invite and saves the new one together; 'conflict' if the old one changed meanwhile. */
  resend(old: Invite, fresh: Invite, maxPending: number, now: Date, inviter: Inviter): Promise<CreateInviteResult | 'conflict'>;
  /** One of the business's invites (never another business's). */
  get(orgId: string, id: string): Promise<Invite | null>;
  findByCodeHash(codeHash: string): Promise<Invite | null>;
  findByLinkHash(linkHash: string): Promise<Invite | null>;
  /** Not used and not revoked, created since `since`, newest first: pending and expired. */
  listOpen(orgId: string, since: Date): Promise<Invite[]>;
  /** Saves a revoke if the invite is still unused and not revoked. */
  saveRevoke(invite: Invite): Promise<boolean>;
  /**
   * Uses the invite and starts the membership in one transaction, with the activity line and the
   * MemberJoined event. 'invite_gone': used or revoked meanwhile; 'already_in_team': the user
   * joined or started a team meanwhile (one team per staff account).
   */
  join(invite: Invite, member: Member): Promise<'joined' | 'invite_gone' | 'already_in_team'>;
}

export const INVITE_REPOSITORY = Symbol('InviteRepository');
