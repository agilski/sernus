import { Injectable, type OnModuleInit } from '@nestjs/common';
import { CatalogUsers } from '../../catalog/application/ports/catalog-users.js';
import { PrismaService } from '../../../shared/infrastructure/prisma/prisma.service.js';

/** Tells the catalog how many businesses (in any state) are in each category and serve each area, for S01 (13.3). */
@Injectable()
export class CatalogUserSource implements OnModuleInit {
  constructor(
    private readonly users: CatalogUsers,
    private readonly prisma: PrismaService,
  ) {}

  onModuleInit() {
    this.users.use({
      businessesByCategory: async () => {
        const rows = await this.prisma.providerOrg.groupBy({ by: ['categoryId'], where: { categoryId: { not: null } }, _count: { _all: true } });
        return new Map(rows.flatMap((r) => (r.categoryId ? [[r.categoryId, r._count._all] as const] : [])));
      },
      businessesByArea: async () => {
        const rows = await this.prisma.providerArea.groupBy({ by: ['areaId'], _count: { _all: true } });
        return new Map(rows.map((r) => [r.areaId, r._count._all] as const));
      },
    });
  }
}
