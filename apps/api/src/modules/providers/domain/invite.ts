import { INVITE_TTL_DAYS, type InvitableRole, type InviteStatus } from '@sernus/contracts';
import { RuleViolationError } from '../../../shared/domain/errors.js';
import { Member } from './member.js';

export interface InviteProps {
  id: string;
  orgId: string;
  role: InvitableRole;
  /** Keyed hash of the code, to find it; the code itself is only kept sealed (encrypted). */
  codeHash: string;
  codeSealed: string;
  /** The same for the link token; null only on invites made before links had their own token. */
  linkHash: string | null;
  linkSealed: string | null;
  /** The inviter's user id. */
  createdBy: string;
  createdAt: Date;
  expiresAt: Date;
  usedAt: Date | null;
  usedBy: string | null;
  revokedAt: Date | null;
}

const TTL_MS = INVITE_TTL_DAYS * 24 * 60 * 60 * 1000;
const rule = (code: string, message: string) => new RuleViolationError(code, message);

/** A single-use invite into a team, with the role the inviter picked; valid 7 days (TM-01). */
export class Invite {
  private constructor(private props: InviteProps) {}

  static create(input: { id: string; orgId: string; role: InvitableRole; createdBy: string; now: Date; codeHash: string; codeSealed: string; linkHash: string; linkSealed: string }): Invite {
    const { now, ...rest } = input;
    return new Invite({ ...rest, createdAt: now, expiresAt: new Date(now.getTime() + TTL_MS), usedAt: null, usedBy: null, revokedAt: null });
  }

  static restore(props: InviteProps): Invite {
    return new Invite({ ...props });
  }

  snapshot(): InviteProps {
    return { ...this.props };
  }

  get id() { return this.props.id; }
  get orgId() { return this.props.orgId; }
  get role() { return this.props.role; }
  get createdBy() { return this.props.createdBy; }
  get createdAt() { return this.props.createdAt; }
  get expiresAt() { return this.props.expiresAt; }
  get codeSealed() { return this.props.codeSealed; }
  get linkSealed() { return this.props.linkSealed; }

  /** Expiry is checked when used: no job needed. */
  statusAt(now: Date): InviteStatus {
    if (this.props.revokedAt) return 'revoked';
    if (this.props.usedAt) return 'used';
    return now >= this.props.expiresAt ? 'expired' : 'pending';
  }

  /** The invitee joins (TM-02): the invite is used up and the membership starts with its role. */
  accept(input: { memberId: string; userId: string; now: Date }): Member {
    const status = this.statusAt(input.now);
    if (status === 'expired') throw rule('INVITE_EXPIRED', 'This invite has expired; ask for a new one');
    if (status === 'used') throw rule('INVITE_USED', 'This invite was already used');
    if (status === 'revoked') throw rule('INVITE_REVOKED', 'This invite was cancelled');
    this.props.usedAt = input.now;
    this.props.usedBy = input.userId;
    return Member.join({ id: input.memberId, orgId: this.props.orgId, userId: input.userId, role: this.props.role, joinedAt: input.now }, this.props.createdBy);
  }

  /** TM-05. */
  revoke(now: Date): void {
    if (this.statusAt(now) !== 'pending') throw rule('INVITE_NOT_PENDING', 'Only a pending invite can be cancelled');
    this.props.revokedAt = now;
  }

  /**
   * Resend makes a new invite with the same role, only once this one has expired (TM-03); this one
   * is retired (revoked), so the Team page lists only the new one.
   */
  retireForResend(now: Date): void {
    if (this.statusAt(now) !== 'expired') throw rule('INVITE_NOT_EXPIRED', 'Only an expired invite can be sent again');
    this.props.revokedAt = now;
  }
}
