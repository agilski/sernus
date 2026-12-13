import { Injectable } from '@nestjs/common';
import { InvitableRole } from '@sernus/contracts';
import { Prisma } from '../../../generated/prisma/client.js';
import { newId } from '../../../shared/domain/id.js';
import { OutboxWriter } from '../../../shared/infrastructure/outbox/outbox.writer.js';
import { PrismaService } from '../../../shared/infrastructure/prisma/prisma.service.js';
import { PrismaTransactions } from '../../../shared/infrastructure/prisma/prisma-transactions.js';
import type { CreateInviteResult, InviteRepository, Inviter } from '../application/ports/invite.repository.js';
import type { ActivityLine, InviteRevocation, JobLine, TeamRepository } from '../application/ports/team.repository.js';
import { Invite } from '../domain/invite.js';
import { Member, type ActivityRecord, type TeamMemberProps } from '../domain/member.js';

type Tx = Prisma.TransactionClient;
type InviteRow = Prisma.ProviderInviteGetPayload<object>;

/** Advisory lock namespace for a business's invites (3.4 services use 3400001). */
const INVITES_LOCK = 3600001;

const toInvite = (r: InviteRow) =>
  Invite.restore({
    id: r.id,
    orgId: r.orgId,
    role: InvitableRole.parse(r.role),
    codeHash: r.codeHash,
    codeSealed: r.codeSealed,
    linkHash: r.linkHash,
    linkSealed: r.linkSealed,
    createdBy: r.createdBy,
    createdAt: r.createdAt,
    expiresAt: r.expiresAt,
    usedAt: r.usedAt,
    usedBy: r.usedBy,
    revokedAt: r.revokedAt,
  });

const isUniqueViolation = (error: unknown, index?: string) =>
  error instanceof Prisma.PrismaClientKnownRequestError &&
  error.code === 'P2002' &&
  (index === undefined || JSON.stringify(error.meta ?? {}).includes(index));

/** Saves a member's activity lines and events with the change, in its transaction. */
const writeMemberChange = async (tx: Tx, outbox: OutboxWriter, member: Member) => {
  const lines: ActivityRecord[] = member.pullActivity();
  if (lines.length > 0) await tx.memberActivity.createMany({ data: lines.map((l) => ({ id: newId(), ...l })) });
  await outbox.append(tx, member.pullEvents());
};

class CodeTaken extends Error {}

/**
 * The business's invite lock: invite creation and member removals / role changes take it, so an
 * invite is either saved before a removal (and revoked by it) or sees the inviter gone.
 */
const lockInvites = (tx: Tx, orgId: string) => tx.$executeRaw`SELECT pg_advisory_xact_lock(${INVITES_LOCK}::int, hashtext(${orgId}))`;

@Injectable()
export class PrismaInviteRepository implements InviteRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: OutboxWriter,
  ) {}

  create(invite: Invite, maxPending: number, now: Date, inviter: Inviter): Promise<CreateInviteResult> {
    return this.inLock(invite.orgId, maxPending, now, inviter, async (tx) => {
      await this.insert(tx, invite);
      return 'saved';
    });
  }

  resend(old: Invite, fresh: Invite, maxPending: number, now: Date, inviter: Inviter): Promise<CreateInviteResult | 'conflict'> {
    return this.inLock(fresh.orgId, maxPending, now, inviter, async (tx) => {
      const { count } = await tx.providerInvite.updateMany({
        where: { id: old.id, orgId: old.orgId, usedAt: null, revokedAt: null, expiresAt: { lte: now } },
        data: { revokedAt: old.snapshot().revokedAt },
      });
      if (count === 0) return 'conflict';
      await this.insert(tx, fresh);
      return 'saved';
    });
  }

  async get(orgId: string, id: string) {
    const row = await this.prisma.providerInvite.findFirst({ where: { id, orgId } });
    return row ? toInvite(row) : null;
  }

  async findByLinkHash(linkHash: string) {
    const row = await this.prisma.providerInvite.findUnique({ where: { linkHash } });
    return row ? toInvite(row) : null;
  }

  async findByCodeHash(codeHash: string) {
    const row = await this.prisma.providerInvite.findUnique({ where: { codeHash } });
    return row ? toInvite(row) : null;
  }

  async listOpen(orgId: string, since: Date) {
    const rows = await this.prisma.providerInvite.findMany({
      where: { orgId, usedAt: null, revokedAt: null, createdAt: { gte: since } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 100,
    });
    return rows.map(toInvite);
  }

  async saveRevoke(invite: Invite) {
    const { count } = await this.prisma.providerInvite.updateMany({
      where: { id: invite.id, orgId: invite.orgId, usedAt: null, revokedAt: null },
      data: { revokedAt: invite.snapshot().revokedAt },
    });
    return count === 1;
  }

  async join(invite: Invite, member: Member): Promise<'joined' | 'invite_gone' | 'already_in_team'> {
    const { usedAt, usedBy } = invite.snapshot();
    const m = member.snapshot();
    try {
      return await this.prisma.$transaction(async (tx) => {
        const { count } = await tx.providerInvite.updateMany({
          where: { id: invite.id, usedAt: null, revokedAt: null },
          data: { usedAt, usedBy },
        });
        if (count === 0) return 'invite_gone' as const;
        await tx.providerMember.create({
          data: { id: m.id, orgId: m.orgId, userId: m.userId, role: m.role, status: m.status, joinedAt: m.joinedAt, removedAt: null, takesJobs: m.takesJobs },
        });
        await writeMemberChange(tx, this.outbox, member);
        return 'joined' as const;
      });
    } catch (error) {
      // provider_members_one_active_team_key: the user joined or started a team meanwhile; the
      // transaction rolled back, so the invite stays unused.
      if (isUniqueViolation(error)) return 'already_in_team';
      throw error;
    }
  }

  /** Counts pending invites and saves under a per-business lock, so two adds can't pass the limit. */
  private async inLock<R extends string>(
    orgId: string,
    maxPending: number,
    now: Date,
    inviter: Inviter,
    save: (tx: Tx) => Promise<R>,
  ): Promise<R | 'too_many' | 'code_taken' | 'inviter_changed'> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        await lockInvites(tx, orgId);
        const active = await tx.providerMember.count({ where: { orgId, userId: inviter.userId, role: inviter.role, removedAt: null } });
        if (active === 0) return 'inviter_changed' as const;
        const pending = await tx.providerInvite.count({ where: { orgId, usedAt: null, revokedAt: null, expiresAt: { gt: now } } });
        if (pending >= maxPending) return 'too_many' as const;
        return save(tx);
      });
    } catch (error) {
      if (error instanceof CodeTaken) return 'code_taken';
      throw error;
    }
  }

  private async insert(tx: Tx, invite: Invite) {
    const p = invite.snapshot();
    try {
      await tx.providerInvite.create({ data: { ...p } });
    } catch (error) {
      if (isUniqueViolation(error)) throw new CodeTaken();
      throw error;
    }
  }
}

/** Joins the caller's unit of work (a removal moving the member's jobs first), else runs on its own. */
@Injectable()
export class PrismaTeamRepository implements TeamRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tx: PrismaTransactions,
    private readonly outbox: OutboxWriter,
  ) {}

  async listActive(orgId: string): Promise<TeamMemberProps[]> {
    return this.prisma.providerMember.findMany({ where: { orgId, removedAt: null }, orderBy: [{ joinedAt: 'asc' }, { id: 'asc' }] });
  }

  async get(orgId: string, memberId: string) {
    const row = await this.prisma.providerMember.findFirst({ where: { id: memberId, orgId, removedAt: null } });
    return row ? Member.restore(row) : null;
  }

  async exists(orgId: string, memberId: string) {
    return (await this.prisma.providerMember.count({ where: { id: memberId, orgId } })) > 0;
  }

  async save(member: Member, loadedRole: TeamMemberProps['role'], revoke: InviteRevocation) {
    const { id, orgId, role, removedAt, takesJobs } = member.snapshot();
    return this.tx.run(async () => {
      const tx = this.tx.client;
      await lockInvites(tx, orgId);
      const { count } = await tx.providerMember.updateMany({ where: { id, orgId, removedAt: null, role: loadedRole }, data: { role, removedAt, takesJobs } });
      if (count === 0) return false;
      if (revoke.roles.length > 0) {
        // A join racing this either used the invite first (stays used) or finds it revoked.
        await tx.providerInvite.updateMany({
          where: { orgId, role: { in: [...revoke.roles] }, usedAt: null, revokedAt: null, expiresAt: { gt: revoke.at } },
          data: { revokedAt: revoke.at },
        });
      }
      await writeMemberChange(tx, this.outbox, member);
      return true;
    });
  }

  async recordJobLines(lines: readonly JobLine[]) {
    await this.tx.run(async () => {
      for (const l of lines) {
        const seen = await this.tx.client.memberActivity.count({ where: { orgId: l.orgId, memberId: l.memberId, bookingId: l.bookingId, kind: l.kind, at: l.at } });
        if (seen === 0) await this.tx.client.memberActivity.create({ data: { id: newId(), ...l } });
      }
    });
  }

  async activity(orgId: string, memberId: string): Promise<ActivityLine[]> {
    const rows = await this.prisma.memberActivity.findMany({ where: { orgId, memberId }, orderBy: [{ at: 'desc' }, { id: 'desc' }], take: 200 });
    return rows.map(({ dates, ...r }) => ({ ...r, dates: r.kind.startsWith('days_off') ? (dates ?? []).map((d) => d.toISOString().slice(0, 10)) : null }));
  }
}
