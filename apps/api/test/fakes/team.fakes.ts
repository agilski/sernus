import type { JobTransfers } from '../../src/shared/application/access/job-transfers.port.js';
import { INVITE_CODE_ALPHABET } from '@sernus/contracts';
import type { DomainEvent } from '../../src/shared/domain/domain-event.js';
import type { AccountNames } from '../../src/modules/providers/application/ports/account-names.port.js';
import type { InviteGuessBudget } from '../../src/modules/providers/application/ports/invite-guess-budget.port.js';
import type { InviteCodes } from '../../src/modules/providers/application/ports/invite-codes.port.js';
import type { CreateInviteResult, InviteRepository, Inviter } from '../../src/modules/providers/application/ports/invite.repository.js';
import type { ActivityLine, InviteRevocation, JobLine, TeamRepository } from '../../src/modules/providers/application/ports/team.repository.js';
import { Invite } from '../../src/modules/providers/domain/invite.js';
import { Member, type TeamMemberProps } from '../../src/modules/providers/domain/member.js';
import type { InMemoryProviderOrgs } from './providers.fakes.js';

/** Codes in order (`K7M222`, `K7M223`, …) unless the test queues some; hash and seal are readable. */
export class FakeInviteCodes implements InviteCodes {
  readonly queued: string[] = [];
  #next = 0;

  generate() {
    const queued = this.queued.shift();
    if (queued) return queued;
    const n = this.#next++;
    return `K7M2${INVITE_CODE_ALPHABET[24 + Math.floor(n / 32)]}${INVITE_CODE_ALPHABET[(n + 24) % 32]}`;
  }
  #nextLink = 0;
  generateLinkToken() {
    return `L${String(this.#nextLink++).padStart(21, '0')}`;
  }
  hash(code: string) {
    return `hash:${code}`;
  }
  seal(code: string) {
    return `sealed:${code}`;
  }
  open(sealed: string) {
    return sealed.slice('sealed:'.length);
  }
}

/** `misses` = tries taken and not given back (wrong codes); spent once it reaches `limit`. */
export class FakeInviteGuessBudget implements InviteGuessBudget {
  misses = 0;
  constructor(readonly limit = Number.POSITIVE_INFINITY) {}

  async take() {
    if (this.misses >= this.limit) return null;
    this.misses++;
    return 'ticket';
  }
  async giveBack(_ticket: string) {
    this.misses = Math.max(0, this.misses - 1);
  }
}

export class FakeAccountNames implements AccountNames {
  readonly names = new Map<string, string>();

  async namesOf(userIds: readonly string[]) {
    return new Map(userIds.map((id) => [id, this.names.get(id) ?? null]));
  }
}

/** Members live in the business fake's list, so the membership lookup sees joins and removals. */
export class InMemoryTeam implements TeamRepository {
  readonly activityLog: ActivityLine[] = [];
  readonly events: DomainEvent[] = [];
  #seq = 0;

  constructor(private readonly orgs: InMemoryProviderOrgs) {}

  async listActive(orgId: string): Promise<TeamMemberProps[]> {
    return this.orgs.members.filter((m) => m.orgId === orgId && m.removedAt === null).map((m) => ({ ...m, status: 'active' as const }));
  }

  async get(orgId: string, memberId: string) {
    const m = this.orgs.members.find((x) => x.id === memberId && x.orgId === orgId && x.removedAt === null);
    return m ? Member.restore({ ...m, status: 'active' }) : null;
  }

  async exists(orgId: string, memberId: string) {
    return this.orgs.members.some((x) => x.id === memberId && x.orgId === orgId);
  }

  /** Set by InMemoryInvites, so a removal can revoke invites. */
  invites = new Map<string, Invite>();

  async save(member: Member, loadedRole: TeamMemberProps['role'], revoke: InviteRevocation) {
    const stored = this.orgs.members.find((x) => x.id === member.id);
    if (!stored || stored.removedAt !== null || stored.role !== loadedRole) return false;
    const { role, removedAt, takesJobs } = member.snapshot();
    Object.assign(stored, { role, removedAt, takesJobs });
    for (const [id, invite] of this.invites) {
      const i = invite.snapshot();
      if (i.orgId === member.snapshot().orgId && revoke.roles.includes(i.role) && invite.statusAt(revoke.at) === 'pending') {
        this.invites.set(id, Invite.restore({ ...i, revokedAt: revoke.at }));
      }
    }
    this.record(member);
    return true;
  }

  async recordJobLines(lines: readonly JobLine[]) {
    for (const l of lines) {
      const seen = this.activityLog.some((a) => a.memberId === l.memberId && a.bookingId === l.bookingId && a.kind === l.kind && a.at.getTime() === l.at.getTime());
      if (!seen) this.activityLog.push({ ...l, id: `act-${++this.#seq}`, role: null, previousRole: null, dates: null });
    }
  }

  async activity(orgId: string, memberId: string) {
    return this.activityLog.filter((a) => a.orgId === orgId && a.memberId === memberId).toReversed();
  }

  record(member: Member) {
    this.events.push(...member.pullEvents());
    this.activityLog.push(...member.pullActivity().map((a) => ({ ...a, id: `act-${++this.#seq}`, dates: null, bookingId: null })));
  }
}

export class InMemoryInvites implements InviteRepository {
  readonly invites = new Map<string, Invite>();

  constructor(
    private readonly orgs: InMemoryProviderOrgs,
    private readonly team: InMemoryTeam,
  ) {
    team.invites = this.invites;
  }

  async create(invite: Invite, maxPending: number, now: Date, inviter: Inviter): Promise<CreateInviteResult> {
    if (!this.#stillInvites(invite.orgId, inviter)) return 'inviter_changed';
    const pending = [...this.invites.values()].filter((i) => i.orgId === invite.orgId && i.statusAt(now) === 'pending');
    if (pending.length >= maxPending) return 'too_many';
    if ([...this.invites.values()].some((i) => i.snapshot().codeHash === invite.snapshot().codeHash)) return 'code_taken';
    this.invites.set(invite.id, Invite.restore(invite.snapshot()));
    return 'saved';
  }

  #stillInvites(orgId: string, inviter: Inviter) {
    return this.orgs.members.some((m) => m.orgId === orgId && m.userId === inviter.userId && m.role === inviter.role && m.removedAt === null);
  }

  async resend(old: Invite, fresh: Invite, maxPending: number, now: Date, inviter: Inviter) {
    if (!this.#stillInvites(fresh.orgId, inviter)) return 'inviter_changed' as const;
    const stored = this.invites.get(old.id);
    if (!stored || stored.statusAt(now) !== 'expired') return 'conflict' as const;
    const result = await this.create(fresh, maxPending, now, inviter);
    if (result === 'saved') this.invites.set(old.id, Invite.restore(old.snapshot()));
    return result;
  }

  async get(orgId: string, id: string) {
    const i = this.invites.get(id);
    return i && i.orgId === orgId ? Invite.restore(i.snapshot()) : null;
  }

  async findByLinkHash(linkHash: string) {
    const i = [...this.invites.values()].find((x) => x.snapshot().linkHash === linkHash);
    return i ? Invite.restore(i.snapshot()) : null;
  }

  async findByCodeHash(codeHash: string) {
    const i = [...this.invites.values()].find((x) => x.snapshot().codeHash === codeHash);
    return i ? Invite.restore(i.snapshot()) : null;
  }

  async listOpen(orgId: string, since: Date) {
    return [...this.invites.values()]
      .filter((i) => i.orgId === orgId && !i.snapshot().usedAt && !i.snapshot().revokedAt && i.createdAt >= since)
      .toSorted((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .map((i) => Invite.restore(i.snapshot()));
  }

  async saveRevoke(invite: Invite) {
    const stored = this.invites.get(invite.id);
    if (!stored || stored.snapshot().usedAt || stored.snapshot().revokedAt) return false;
    this.invites.set(invite.id, Invite.restore(invite.snapshot()));
    return true;
  }

  async join(invite: Invite, member: Member) {
    const stored = this.invites.get(invite.id);
    if (!stored || stored.snapshot().usedAt || stored.snapshot().revokedAt) return 'invite_gone' as const;
    if (await this.orgs.findActive(member.userId)) return 'already_in_team' as const;
    this.invites.set(invite.id, Invite.restore(invite.snapshot()));
    const { id, orgId, userId, role, joinedAt, removedAt, takesJobs } = member.snapshot();
    this.orgs.members.push({ id, orgId, userId, role, joinedAt, removedAt, takesJobs });
    this.team.record(member);
    return 'joined' as const;
  }
}

/** A member's jobs as dispatch would report them; `transfer` records the moves (or throws `refuse`). */
export class FakeJobTransfers implements JobTransfers {
  jobs = new Map<string, { upcoming: string[]; started: string[] }>();
  moved: { orgId: string; fromMemberId: string; toMemberId: string; by: string }[] = [];
  refuse: Error | null = null;

  async jobsOf(_orgId: string, memberId: string) {
    return this.jobs.get(memberId) ?? { upcoming: [], started: [] };
  }

  async transfer(input: { orgId: string; fromMemberId: string; toMemberId: string; by: string }) {
    if (this.refuse) throw this.refuse;
    this.moved.push(input);
    const { upcoming } = await this.jobsOf(input.orgId, input.fromMemberId);
    this.jobs.set(input.fromMemberId, { upcoming: [], started: [] });
    return upcoming;
  }
}
