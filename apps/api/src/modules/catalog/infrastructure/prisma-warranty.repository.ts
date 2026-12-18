import { Injectable } from '@nestjs/common';
import type { Prisma } from '../../../generated/prisma/client.js';
import { PrismaService } from '../../../shared/infrastructure/prisma/prisma.service.js';
import type { WarrantyRepository } from '../application/ports/warranty.repository.js';
import { Warranty } from '../domain/warranty.js';

/** First key of the advisory lock that serialises a business's warranty adds (the 20 limit). */
const WARRANTIES_LOCK = 3_400_002;

type Row = Prisma.WarrantyGetPayload<{ include: { services: true } }>;

const toDomain = (row: Row): Warranty =>
  Warranty.restore({
    id: row.id,
    orgId: row.orgId,
    title: row.title,
    covered: row.covered,
    length: { value: row.lengthValue, unit: row.lengthUnit },
    serviceIds: row.services.map((s) => s.listingId).sort(),
    version: row.version,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  });

const columns = (w: Warranty) => {
  const s = w.snapshot();
  return { title: s.title, covered: s.covered, lengthValue: s.length.value, lengthUnit: s.length.unit, version: s.version, updatedAt: s.updatedAt };
};

/** catalog.warranties and warranty_services (no events: nothing else reacts; invoices copy them when sent). */
@Injectable()
export class PrismaWarrantyRepository implements WarrantyRepository {
  constructor(private readonly prisma: PrismaService) {}

  async listForOrg(orgId: string): Promise<Warranty[]> {
    const rows = await this.prisma.warranty.findMany({ where: { orgId }, include: { services: true }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
    return rows.map(toDomain);
  }

  async get(orgId: string, id: string): Promise<Warranty | null> {
    const row = await this.prisma.warranty.findFirst({ where: { id, orgId }, include: { services: true } });
    return row ? toDomain(row) : null;
  }

  async create(warranty: Warranty, max: number): Promise<'saved' | 'too_many'> {
    const s = warranty.snapshot();
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${WARRANTIES_LOCK}::int, hashtext(${s.orgId}))`;
      if ((await tx.warranty.count({ where: { orgId: s.orgId } })) >= max) return 'too_many';
      await tx.warranty.create({ data: { id: s.id, orgId: s.orgId, createdAt: s.createdAt, ...columns(warranty) } });
      await tx.warrantyService.createMany({ data: s.serviceIds.map((listingId) => ({ warrantyId: s.id, listingId })) });
      return 'saved';
    });
  }

  async save(warranty: Warranty, seenVersion: number): Promise<boolean> {
    const s = warranty.snapshot();
    return this.prisma.$transaction(async (tx) => {
      const { count } = await tx.warranty.updateMany({ where: { id: s.id, orgId: s.orgId, version: seenVersion }, data: columns(warranty) });
      if (count !== 1) return false;
      await tx.warrantyService.deleteMany({ where: { warrantyId: s.id } });
      await tx.warrantyService.createMany({ data: s.serviceIds.map((listingId) => ({ warrantyId: s.id, listingId })) });
      return true;
    });
  }

  async remove(orgId: string, id: string): Promise<boolean> {
    const { count } = await this.prisma.warranty.deleteMany({ where: { id, orgId } });
    return count === 1;
  }
}
