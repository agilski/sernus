import { Injectable } from '@nestjs/common';
import { BriefFields, LocalizedText } from '@sernus/contracts';
import { Prisma } from '../../../generated/prisma/client.js';
import { PrismaService } from '../../../shared/infrastructure/prisma/prisma.service.js';
import { BOUNDARY_TOLERANCE_DEGREES, type AreaRepository, type CategoryRepository } from '../application/ports/catalog.repository.js';
import { Area } from '../domain/area.js';
import { Category } from '../domain/category.js';

@Injectable()
export class PrismaCategoryRepository implements CategoryRepository {
  constructor(private readonly prisma: PrismaService) {}

  async list() {
    const rows = await this.prisma.category.findMany({ orderBy: { sortOrder: 'asc' } });
    return rows.map((row) =>
      Category.restore({
        id: row.id,
        slug: row.slug,
        name: LocalizedText.parse(row.name),
        sortOrder: row.sortOrder,
        rules: {
          workWord: row.workWord,
          doerTitle: row.doerTitle,
          evidencePhotosRequired: row.evidencePhotosRequired,
          briefFields: BriefFields.parse(row.briefFields),
          durationPreset: row.durationPreset,
          serviceTypes: row.serviceTypes,
        },
      }),
    );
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
