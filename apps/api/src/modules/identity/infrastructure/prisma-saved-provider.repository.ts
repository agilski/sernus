import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../shared/infrastructure/prisma/prisma.service.js';
import type { SavedProviderRepository } from '../application/ports/saved-provider.repository.js';

@Injectable()
export class PrismaSavedProviderRepository implements SavedProviderRepository {
  constructor(private readonly prisma: PrismaService) {}

  async save(userId: string, orgId: string, at: Date) {
    await this.prisma.savedProvider.createMany({ data: [{ userId, orgId, createdAt: at }], skipDuplicates: true });
  }

  async remove(userId: string, orgId: string) {
    await this.prisma.savedProvider.deleteMany({ where: { userId, orgId } });
  }

  async list(userId: string) {
    const rows = await this.prisma.savedProvider.findMany({ where: { userId }, orderBy: [{ createdAt: 'desc' }, { orgId: 'asc' }], select: { orgId: true } });
    return rows.map((r) => r.orgId);
  }

  async among(userId: string, orgIds: readonly string[]) {
    const rows = await this.prisma.savedProvider.findMany({ where: { userId, orgId: { in: [...orgIds] } }, select: { orgId: true } });
    return rows.map((r) => r.orgId);
  }
}
