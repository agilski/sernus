import { Injectable } from '@nestjs/common';
import { BriefFields, LocalizedText } from '@sernus/contracts';
import { Prisma } from '../../../generated/prisma/client.js';
import type { AdminAuditRecord } from '../../../shared/application/admin-audit.port.js';
import { ConflictError, RuleViolationError } from '../../../shared/domain/errors.js';
import { AdminAuditWriter } from '../../../shared/infrastructure/admin-audit/admin-audit.writer.js';
import { PrismaService } from '../../../shared/infrastructure/prisma/prisma.service.js';
import { BOUNDARY_TOLERANCE_DEGREES, type AreaRepository, type CategoryRepository, type CategoryWriter } from '../application/ports/catalog.repository.js';
import { Area } from '../domain/area.js';
import { Category } from '../domain/category.js';

type CategoryRow = Awaited<ReturnType<PrismaService['category']['findMany']>>[number];

const toCategory = (row: CategoryRow): Category =>
  Category.restore({
    id: row.id,
    slug: row.slug,
    name: LocalizedText.parse(row.name),
    sortOrder: row.sortOrder,
    hidden: row.hidden,
    version: row.version,
    rules: {
      workWord: row.workWord,
      doerTitle: row.doerTitle,
      evidencePhotosRequired: row.evidencePhotosRequired,
      briefFields: BriefFields.parse(row.briefFields),
      durationPreset: row.durationPreset,
      serviceTypes: row.serviceTypes,
    },
  });

const ruleColumns = (c: Category) => {
  const r = c.rules;
  return {
    name: c.name,
    workWord: r.workWord,
    doerTitle: r.doerTitle,
    evidencePhotosRequired: r.evidencePhotosRequired,
    briefFields: r.briefFields,
    durationPreset: r.durationPreset,
    serviceTypes: r.serviceTypes,
  };
};

const changed = () => new ConflictError('The category changed meanwhile; reload');

@Injectable()
export class PrismaCategoryRepository implements CategoryRepository, CategoryWriter {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AdminAuditWriter,
  ) {}

  async list() {
    return (await this.prisma.category.findMany({ orderBy: { sortOrder: 'asc' } })).map(toCategory);
  }

  async get(id: string) {
    const row = await this.prisma.category.findUnique({ where: { id } });
    return row ? toCategory(row) : null;
  }

  async create(category: Category, audit: AdminAuditRecord[]) {
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.category.create({
          data: { id: category.id, slug: category.slug, sortOrder: category.sortOrder, hidden: false, version: 0, createdAt: new Date(), ...ruleColumns(category) },
        });
        await this.audit.append(tx, audit);
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new RuleViolationError('CATEGORY_SLUG_TAKEN', 'Another category has this slug');
      }
      throw error;
    }
  }

  async save(category: Category, audit: AdminAuditRecord[]) {
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.category.updateMany({
        where: { id: category.id, version: category.version },
        data: { ...ruleColumns(category), hidden: category.hidden, version: { increment: 1 } },
      });
      if (count === 0) throw changed();
      await this.audit.append(tx, audit);
    });
  }

  async delete(category: Category, audit: AdminAuditRecord[]) {
    await this.prisma.$transaction(async (tx) => {
      // Only while still hidden and at the version read: a category shown again meanwhile stays.
      const { count } = await tx.category.deleteMany({ where: { id: category.id, version: category.version, hidden: true } });
      if (count === 0) throw changed();
      await this.audit.append(tx, audit);
    });
  }

  async reorder(order: { id: string; sortOrder: number }[], audit: AdminAuditRecord[]) {
    await this.prisma.$transaction(async (tx) => {
      for (const { id, sortOrder } of order) {
        // A category deleted since the list was read: the new order is stale.
        const { count } = await tx.category.updateMany({ where: { id }, data: { sortOrder } });
        if (count === 0) throw changed();
      }
      await this.audit.append(tx, audit);
    });
  }
}

@Injectable()
export class PrismaAreaRepository implements AreaRepository {
  constructor(private readonly prisma: PrismaService) {}

  async list() {
    const rows = await this.prisma.area.findMany({ orderBy: { sortOrder: 'asc' } });
    return rows.map((row) =>
      Area.restore({ id: row.id, slug: row.slug, name: LocalizedText.parse(row.name), status: row.status, hidden: row.hidden, sortOrder: row.sortOrder }),
    );
  }

  async areaAt(lat: number, lng: number) {
    const point = Prisma.sql`ST_SetSRID(ST_MakePoint(${lng}::float8, ${lat}::float8), 4326)`;
    const rows = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT id FROM catalog.areas
      WHERE boundary IS NOT NULL AND ST_DWithin(boundary, ${point}, ${BOUNDARY_TOLERANCE_DEGREES}::float8)
      ORDER BY ST_Distance(boundary, ${point}), sort_order
      LIMIT 1`;
    return rows[0]?.id ?? null;
  }
}
