import { Injectable } from '@nestjs/common';
import { Bank, FlaggedStep, ProviderProfile, type ProviderOrgStatus } from '@sernus/contracts';
import { Prisma } from '../../../generated/prisma/client.js';
import type { MembershipLookup } from '../../../shared/application/access/membership-lookup.port.js';
import type { AdminAuditRecord } from '../../../shared/application/admin-audit.port.js';
import { newId } from '../../../shared/domain/id.js';
import { AdminAuditWriter } from '../../../shared/infrastructure/admin-audit/admin-audit.writer.js';
import { OutboxWriter } from '../../../shared/infrastructure/outbox/outbox.writer.js';
import { PrismaService } from '../../../shared/infrastructure/prisma/prisma.service.js';
import type { ProviderOrgRepository } from '../application/ports/provider-org.repository.js';
import type { ReviewHistory } from '../application/ports/review-history.port.js';
import { ProviderOrg, type Links, type MemberProps, type PaymentMethod, type PaymentRejection } from '../domain/provider-org.js';
import type { ReviewRecord } from '../domain/review-history.js';

type Tx = Prisma.TransactionClient;

const WITH_SETUP = {
  areas: { orderBy: { areaId: 'asc' } },
  photos: { orderBy: { position: 'asc' } },
  workingHours: { orderBy: { weekday: 'asc' } },
  paymentMethods: { orderBy: { id: 'asc' } },
  ownerId: true,
} as const satisfies Prisma.ProviderOrgInclude;

type Row = Prisma.ProviderOrgGetPayload<{ include: typeof WITH_SETUP }>;

const NO_LINKS: Links = { website: null, instagram: null, facebook: null, googleMaps: null };
const toTime = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
const toMinute = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

const toDomain = (row: Row): ProviderOrg => {
  const photo = (kind: 'cover' | 'profile') => row.photos.find((p) => p.kind === kind)?.mediaId ?? null;
  return ProviderOrg.restore({
    id: row.id,
    name: row.name,
    details: row.details,
    yearsExperience: row.yearsExperience,
    status: row.status,
    categoryId: row.categoryId,
    suggestedCategory: row.suggestedCategory,
    suggestionDeclined: row.suggestionDeclinedReason && row.suggestionDeclinedAt ? { reason: row.suggestionDeclinedReason, at: row.suggestionDeclinedAt } : null,
    location: row.address !== null && row.lat !== null && row.lng !== null ? { address: row.address, lat: row.lat, lng: row.lng } : null,
    areaIds: row.areas.map((a) => a.areaId),
    photos: {
      coverMediaId: photo('cover'),
      profileMediaId: photo('profile'),
      galleryMediaIds: row.photos.filter((p) => p.kind === 'gallery').map((p) => p.mediaId),
    },
    workingHours: row.workingHours.map((h) => ({ weekday: h.weekday, opens: toTime(h.opensMinute), closes: toTime(h.closesMinute) })),
    workingHoursSavedAt: row.workingHoursSavedAt,
    links: ProviderProfile.shape.links.parse({ ...NO_LINKS, ...(row.links as object) }),
    paymentMethods: row.paymentMethods.map((m): PaymentMethod =>
      m.kind === 'bank'
        ? { id: m.id, kind: 'bank', bank: Bank.parse(m.bank), accountNumber: m.accountNumber!, accountHolder: m.accountHolder!, isMain: m.isMain, review: m.review }
        : { id: m.id, kind: 'qris', mediaId: m.qrisMediaId!, review: m.review },
    ),
    ownerId: row.ownerId ? { mediaId: row.ownerId.ktpMediaId, uploadedAt: row.ownerId.uploadedAt } : null,
    timeZone: row.timeZone,
    bookingsPaused: row.bookingsPaused,
    suspension: row.suspendedReason !== null && row.suspendedAt !== null ? { reason: row.suspendedReason, at: row.suspendedAt } : null,
    createdAt: row.createdAt,
    submittedAt: row.submittedAt,
    approvedAt: row.approvedAt,
    version: row.version,
  });
};

/** The business's own columns (not its id, creation time or version). */
const columns = (org: ProviderOrg) => ({
  name: org.name,
  details: org.details,
  yearsExperience: org.yearsExperience,
  status: org.status,
  categoryId: org.categoryId,
  suggestedCategory: org.suggestedCategory,
  suggestionDeclinedReason: org.suggestionDeclined?.reason ?? null,
  suggestionDeclinedAt: org.suggestionDeclined?.at ?? null,
  address: org.location?.address ?? null,
  lat: org.location?.lat ?? null,
  lng: org.location?.lng ?? null,
  links: org.links as unknown as Prisma.InputJsonValue,
  workingHoursSavedAt: org.workingHoursSavedAt,
  timeZone: org.timeZone,
  submittedAt: org.submittedAt,
  approvedAt: org.approvedAt,
  suspendedReason: org.suspension?.reason ?? null,
  suspendedAt: org.suspension?.at ?? null,
});

@Injectable()
export class PrismaProviderOrgRepository implements ProviderOrgRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: OutboxWriter,
    private readonly adminAudit: AdminAuditWriter,
  ) {}

  async start(org: ProviderOrg, owner: MemberProps): Promise<boolean> {
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.providerOrg.create({ data: { id: org.id, createdAt: org.createdAt, version: org.version, ...columns(org) } });
        await tx.providerMember.create({
          data: { id: owner.id, orgId: owner.orgId, userId: owner.userId, role: owner.role, joinedAt: owner.joinedAt, removedAt: owner.removedAt, takesJobs: owner.takesJobs },
        });
        await this.writeSetup(tx, org);
      });
      return true;
    } catch (error) {
      // provider_members_one_active_team_key: the user joined or started another team meanwhile.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') return false;
      throw error;
    }
  }

  async get(orgId: string): Promise<ProviderOrg | null> {
    const row = await this.prisma.providerOrg.findUnique({ where: { id: orgId }, include: WITH_SETUP });
    return row ? toDomain(row) : null;
  }

  async save(org: ProviderOrg, audit: readonly AdminAuditRecord[] = []): Promise<boolean> {
    const events = org.pullEvents();
    const reviews = org.pullReviewRecords();
    const rejections = org.pullPaymentRejections();
    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.providerOrg.updateMany({
        where: { id: org.id, version: org.version },
        data: { ...columns(org), version: { increment: 1 } },
      });
      if (count === 0) return false;
      await this.writeSetup(tx, org);
      await this.outbox.append(tx, events);
      if (reviews.length > 0) {
        await tx.providerReview.createMany({
          data: reviews.map((r) => ({
            id: newId(),
            orgId: r.orgId,
            action: r.action,
            actorId: r.actorId,
            reason: r.reason,
            note: r.note,
            steps: r.steps as unknown as Prisma.InputJsonValue,
            at: r.at,
          })),
        });
      }
      if (rejections.length > 0) {
        await tx.paymentMethodRejection.createMany({
          data: rejections.map((r) => ({
            id: r.id,
            orgId: r.orgId,
            kind: r.kind,
            bank: r.bank,
            accountNumberLast4: r.accountNumberLast4,
            reason: r.reason,
            note: r.note,
            adminId: r.adminId,
            rejectedAt: r.at,
          })),
        });
      }
      await this.adminAudit.append(tx, audit);
      return true;
    });
  }

  async countMembers(orgId: string): Promise<number> {
    return this.prisma.providerMember.count({ where: { orgId, removedAt: null } });
  }

  async countJobTakers(orgId: string): Promise<number> {
    return this.prisma.providerMember.count({ where: { orgId, removedAt: null, OR: [{ role: 'operator' }, { takesJobs: true }] } });
  }

  async ownerOf(orgId: string): Promise<string | null> {
    const owner = await this.prisma.providerMember.findFirst({ where: { orgId, role: 'owner', removedAt: null }, select: { userId: true } });
    return owner?.userId ?? null;
  }

  async list(statuses: readonly ProviderOrgStatus[] | null, limit: number): Promise<ProviderOrg[]> {
    const rows = await this.prisma.providerOrg.findMany({
      where: statuses ? { status: { in: [...statuses] } } : {},
      orderBy: [{ submittedAt: { sort: 'asc', nulls: 'last' } }, { createdAt: 'desc' }, { id: 'asc' }],
      take: limit,
      include: WITH_SETUP,
    });
    return rows.map(toDomain);
  }

  async withCategorySuggestions(limit: number): Promise<ProviderOrg[]> {
    const rows = await this.prisma.providerOrg.findMany({
      where: { suggestedCategory: { not: null }, status: { not: 'rejected' } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: limit,
      include: WITH_SETUP,
    });
    return rows.map(toDomain);
  }

  async withPendingPaymentMethods(limit: number): Promise<ProviderOrg[]> {
    // The oldest waiting method per business decides the order.
    const waiting = await this.prisma.providerPaymentMethod.groupBy({
      by: ['orgId'],
      where: { review: 'pending' },
      _min: { createdAt: true },
      orderBy: { _min: { createdAt: 'asc' } },
      take: limit,
    });
    const rows = await this.prisma.providerOrg.findMany({ where: { id: { in: waiting.map((w) => w.orgId) } }, include: WITH_SETUP });
    const byId = new Map(rows.map((r) => [r.id, r]));
    return waiting.flatMap((w) => (byId.has(w.orgId) ? [toDomain(byId.get(w.orgId)!)] : []));
  }

  async paymentRejectionsSince(orgId: string, since: Date): Promise<PaymentRejection[]> {
    const rows = await this.prisma.paymentMethodRejection.findMany({ where: { orgId, rejectedAt: { gte: since } }, orderBy: [{ rejectedAt: 'desc' }, { id: 'desc' }] });
    return rows.map((r) => ({
      id: r.id,
      orgId: r.orgId,
      kind: r.kind,
      bank: r.bank === null ? null : Bank.parse(r.bank),
      accountNumberLast4: r.accountNumberLast4,
      reason: r.reason,
      note: r.note,
      adminId: r.adminId,
      at: r.rejectedAt,
    }));
  }

  async deletePaymentRejectionsBefore(cutoff: Date): Promise<number> {
    const { count } = await this.prisma.paymentMethodRejection.deleteMany({ where: { rejectedAt: { lt: cutoff } } });
    return count;
  }

  async withOwnerIdApprovedBefore(cutoff: Date): Promise<string[]> {
    const rows = await this.prisma.providerOrg.findMany({
      where: { approvedAt: { lt: cutoff }, ownerId: { isNot: null } },
      select: { id: true },
      orderBy: { approvedAt: 'asc' },
      take: 500,
    });
    return rows.map((r) => r.id);
  }

  /**
   * Rewrites the setup tables to match the business. Runs inside the version-guarded transaction,
   * so nobody else writes them meanwhile.
   */
  private async writeSetup(tx: Tx, org: ProviderOrg): Promise<void> {
    const orgId = org.id;
    const { photos, paymentMethods, ownerId } = org;

    await tx.providerArea.deleteMany({ where: { orgId } });
    await tx.providerArea.createMany({ data: org.areaIds.map((areaId) => ({ orgId, areaId })) });

    await tx.providerPhoto.deleteMany({ where: { orgId } });
    await tx.providerPhoto.createMany({
      data: [
        ...(photos.coverMediaId ? [{ orgId, mediaId: photos.coverMediaId, kind: 'cover' as const, position: 0 }] : []),
        ...(photos.profileMediaId ? [{ orgId, mediaId: photos.profileMediaId, kind: 'profile' as const, position: 0 }] : []),
        ...photos.galleryMediaIds.map((mediaId, position) => ({ orgId, mediaId, kind: 'gallery' as const, position })),
      ],
    });

    await tx.workingHours.deleteMany({ where: { orgId } });
    await tx.workingHours.createMany({
      data: org.workingHours.map((d) => ({ orgId, weekday: d.weekday, opensMinute: toMinute(d.opens), closesMinute: toMinute(d.closes) })),
    });

    // Payment methods keep their ids and creation times; the main flag is cleared first so the
    // one-main index never sees two.
    await tx.providerPaymentMethod.deleteMany({ where: { orgId, id: { notIn: paymentMethods.map((m) => m.id) } } });
    await tx.providerPaymentMethod.updateMany({ where: { orgId }, data: { isMain: false } });
    for (const m of paymentMethods) {
      const fields =
        m.kind === 'bank'
          ? { kind: 'bank' as const, bank: m.bank, accountNumber: m.accountNumber, accountHolder: m.accountHolder, qrisMediaId: null, isMain: m.isMain, review: m.review }
          : { kind: 'qris' as const, bank: null, accountNumber: null, accountHolder: null, qrisMediaId: m.mediaId, isMain: false, review: m.review };
      await tx.providerPaymentMethod.upsert({ where: { id: m.id }, create: { id: m.id, orgId, createdAt: new Date(), ...fields }, update: fields });
    }

    if (ownerId) {
      const data = { ktpMediaId: ownerId.mediaId, uploadedAt: ownerId.uploadedAt };
      await tx.ownerId.upsert({ where: { orgId }, create: { orgId, ...data }, update: data });
    } else {
      await tx.ownerId.deleteMany({ where: { orgId } });
    }
  }
}

/** The review history, written by the business repository's save. */
@Injectable()
export class PrismaReviewHistory implements ReviewHistory {
  constructor(private readonly prisma: PrismaService) {}

  async history(orgId: string): Promise<ReviewRecord[]> {
    const rows = await this.prisma.providerReview.findMany({ where: { orgId }, orderBy: [{ at: 'asc' }, { id: 'asc' }] });
    return rows.map((r) => ({
      orgId: r.orgId,
      action: r.action,
      actorId: r.actorId,
      reason: r.reason,
      note: r.note,
      steps: FlaggedStep.array().parse(r.steps),
      at: r.at,
    }));
  }
}

/**
 * Read on every provider request. Only active (not removed) memberships count; the business's
 * status doesn't matter, so a suspended provider's team can still sign in and see their data.
 */
@Injectable()
export class PrismaMembershipLookup implements MembershipLookup {
  constructor(private readonly prisma: PrismaService) {}

  async findActive(userId: string) {
    const row = await this.prisma.providerMember.findFirst({ where: { userId, removedAt: null }, select: { orgId: true, role: true } });
    return row ? { orgId: row.orgId, role: row.role } : null;
  }
}
