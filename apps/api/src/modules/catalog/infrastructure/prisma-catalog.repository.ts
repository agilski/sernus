import { Injectable } from '@nestjs/common';
import { BriefFields, LocalizedText } from '@sernus/contracts';
import { PrismaService } from '../../../shared/infrastructure/prisma/prisma.service.js';
import type { AreaRepository, CategoryRepository } from '../application/ports/catalog.repository.js';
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
}
