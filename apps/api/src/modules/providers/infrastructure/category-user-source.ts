import { Injectable, type OnModuleInit } from '@nestjs/common';
import { CategoryUsers } from '../../catalog/application/ports/category-users.js';
import { PrismaService } from '../../../shared/infrastructure/prisma/prisma.service.js';

/** Tells the catalog how many businesses (in any state) are in each category, for S01 Categories (13.3). */
@Injectable()
export class CategoryUserSource implements OnModuleInit {
  constructor(
    private readonly users: CategoryUsers,
    private readonly prisma: PrismaService,
  ) {}

  onModuleInit() {
    this.users.use({
      businessesByCategory: async () => {
        const rows = await this.prisma.providerOrg.groupBy({ by: ['categoryId'], where: { categoryId: { not: null } }, _count: { _all: true } });
        return new Map(rows.flatMap((r) => (r.categoryId ? [[r.categoryId, r._count._all] as const] : [])));
      },
    });
  }
}
