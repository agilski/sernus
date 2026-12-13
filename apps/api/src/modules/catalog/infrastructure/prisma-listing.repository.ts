import { Injectable } from '@nestjs/common';
import type { ListingRequest } from '@sernus/contracts';
import type { Prisma, ServiceListing as Row } from '../../../generated/prisma/client.js';
import { OutboxWriter } from '../../../shared/infrastructure/outbox/outbox.writer.js';
import { escapeLike } from '../../../shared/infrastructure/prisma/like.js';
import { PrismaService } from '../../../shared/infrastructure/prisma/prisma.service.js';
import type { ListingRepository } from '../application/ports/listing.repository.js';
import { Listing } from '../domain/listing.js';

/** First key of the advisory lock that serialises a business's service adds and deletes. */
const LISTINGS_LOCK = 3_400_001;

const toDomain = (row: Row): Listing => {
  const duration = row.durationKind === 'hours' ? { kind: 'hours' as const, hours: row.durationHours! } : { kind: 'full_day' as const };
  const details: ListingRequest =
    row.serviceType === 'standard'
      ? { serviceType: 'standard', title: row.title, description: row.description, price: row.price!, duration, maxQuantity: row.maxQuantity! }
      : {
          serviceType: 'quote',
          title: row.title,
          description: row.description,
          priceFrom: row.priceFrom,
          minimumNoticeDays: row.minimumNoticeDays!,
          duration,
          deposit: row.depositPercent !== null ? { percent: row.depositPercent, refundTerms: row.refundTerms! } : null,
        };
  return Listing.restore({
    id: row.id,
    orgId: row.orgId,
    details,
    status: row.status,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    deletedAt: row.deletedAt,
    version: row.version,
  });
};

/** Every column but the id, owner, creation time and version. */
const columns = (l: Listing) => {
  const d = l.details;
  const standard = d.serviceType === 'standard' ? d : null;
  const quote = d.serviceType === 'quote' ? d : null;
  return {
    serviceType: d.serviceType,
    title: d.title,
    description: d.description,
    price: standard?.price ?? null,
    priceFrom: quote?.priceFrom ?? null,
    durationKind: d.duration.kind,
    durationHours: d.duration.kind === 'hours' ? d.duration.hours : null,
    maxQuantity: standard?.maxQuantity ?? null,
    minimumNoticeDays: quote?.minimumNoticeDays ?? null,
    depositPercent: quote?.deposit?.percent ?? null,
    refundTerms: quote?.deposit?.refundTerms ?? null,
    status: l.status,
    updatedAt: l.updatedAt,
    deletedAt: l.deletedAt,
  } satisfies Prisma.ServiceListingUncheckedUpdateInput;
};

@Injectable()
export class PrismaListingRepository implements ListingRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: OutboxWriter,
  ) {}

  async listForOrg(orgId: string): Promise<Listing[]> {
    const rows = await this.prisma.serviceListing.findMany({ where: { orgId, deletedAt: null }, orderBy: { id: 'asc' } });
    return rows.map(toDomain);
  }

  async activeForOrgs(orgIds: readonly string[]): Promise<Listing[]> {
    const rows = await this.prisma.serviceListing.findMany({ where: { orgId: { in: [...orgIds] }, status: 'active', deletedAt: null }, orderBy: { id: 'asc' } });
    return rows.map(toDomain);
  }

  async findActiveByTitle(text: string, limit: number): Promise<{ orgId: string; title: string }[]> {
    return this.prisma.serviceListing.findMany({
      where: { title: { contains: escapeLike(text), mode: 'insensitive' }, status: 'active', deletedAt: null },
      select: { orgId: true, title: true },
      orderBy: { id: 'asc' },
      take: limit,
    });
  }

  async getById(id: string): Promise<Listing | null> {
    const row = await this.prisma.serviceListing.findFirst({ where: { id, deletedAt: null } });
    return row ? toDomain(row) : null;
  }

  async get(orgId: string, id: string): Promise<Listing | null> {
    const row = await this.prisma.serviceListing.findFirst({ where: { id, orgId, deletedAt: null } });
    return row ? toDomain(row) : null;
  }

  async create(listing: Listing, max: number): Promise<'saved' | 'too_many'> {
    return this.prisma.$transaction(async (tx) => {
      await this.lockBusiness(tx, listing.orgId);
      if ((await tx.serviceListing.count({ where: { orgId: listing.orgId, deletedAt: null } })) >= max) return 'too_many';
      await tx.serviceListing.create({ data: { id: listing.id, orgId: listing.orgId, createdAt: listing.createdAt, version: listing.version, ...columns(listing) } });
      await this.outbox.append(tx, listing.pullEvents());
      return 'saved';
    });
  }

  async save(listing: Listing): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      if (!(await this.update(tx, listing))) return false;
      await this.outbox.append(tx, listing.pullEvents());
      return true;
    });
  }

  async remove(listing: Listing): Promise<'removed' | 'last' | 'conflict'> {
    return this.prisma.$transaction(async (tx) => {
      await this.lockBusiness(tx, listing.orgId);
      if ((await tx.serviceListing.count({ where: { orgId: listing.orgId, deletedAt: null } })) <= 1) return 'last';
      if (!(await this.update(tx, listing))) return 'conflict';
      await this.outbox.append(tx, listing.pullEvents());
      return 'removed';
    });
  }

  private async update(tx: Prisma.TransactionClient, listing: Listing): Promise<boolean> {
    const { count } = await tx.serviceListing.updateMany({
      where: { id: listing.id, orgId: listing.orgId, version: listing.version, deletedAt: null },
      data: { ...columns(listing), version: { increment: 1 } },
    });
    return count === 1;
  }

  /** Held until the transaction ends: adds and deletes for one business run one at a time. */
  private async lockBusiness(tx: Prisma.TransactionClient, orgId: string): Promise<void> {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${LISTINGS_LOCK}::int, hashtext(${orgId}))`;
  }
}
