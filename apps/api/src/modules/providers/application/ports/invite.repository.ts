import type { Invite } from '../../domain/invite.js';
import type { Member } from '../../domain/member.js';

export type CreateInviteResult = 'saved' | 'too_many' | 'code_taken';

export interface InviteRepository {
  /**
   * Saves a new invite unless the business already has `maxPending` pending ones (counted and
   * inserted under a per-business lock), or its code hash is taken (try another code).
   */
  create(invite: Invite, maxPending: number, now: Date): Promise<CreateInviteResult>;
  /** Retires the expired invite and saves the new one together; 'conflict' if the old one changed meanwhile. */
  resend(old: Invite, fresh: Invite, maxPending: number, now: Date): Promise<CreateInviteResult | 'conflict'>;
  /** One of the business's invites (never another business's). */
  get(orgId: string, id: string): Promise<Invite | null>;
  findByCodeHash(codeHash: string): Promise<Invite | null>;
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
