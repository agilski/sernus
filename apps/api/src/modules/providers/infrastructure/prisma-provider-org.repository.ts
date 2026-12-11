import { Injectable } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client.js';
import type { MembershipLookup } from '../../../shared/application/access/membership-lookup.port.js';
import { PrismaService } from '../../../shared/infrastructure/prisma/prisma.service.js';
import type { ProviderOrgRepository } from '../application/ports/provider-org.repository.js';
import { ProviderOrg, type MemberProps } from '../domain/provider-org.js';

@Injectable()
export class PrismaProviderOrgRepository implements ProviderOrgRepository {
  constructor(private readonly prisma: PrismaService) {}

  async start(org: ProviderOrg, owner: MemberProps): Promise<boolean> {
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.providerOrg.create({
          data: { id: org.id, name: org.name, status: org.status, categoryId: org.categoryId, createdAt: org.createdAt, version: org.version },
        });
        await tx.providerMember.create({
          data: { id: owner.id, orgId: owner.orgId, userId: owner.userId, role: owner.role, joinedAt: owner.joinedAt, removedAt: owner.removedAt },
        });
      });
      return true;
    } catch (error) {
      // provider_members_one_active_team_key: the user joined or started another team meanwhile.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') return false;
      throw error;
    }
  }

  async get(orgId: string): Promise<ProviderOrg | null> {
    const row = await this.prisma.providerOrg.findUnique({ where: { id: orgId } });
    return row
      ? ProviderOrg.restore({ id: row.id, name: row.name, status: row.status, categoryId: row.categoryId, createdAt: row.createdAt, version: row.version })
      : null;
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
