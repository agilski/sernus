import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../shared/infrastructure/prisma/prisma.service.js';
import type { PushDevice, PushTokenRegistration, PushTokenRepository } from '../application/ports/push-token.repository.js';

@Injectable()
export class PrismaPushTokenRepository implements PushTokenRepository {
  constructor(private readonly prisma: PrismaService) {}

  async register({ id, userId, sessionId, token, platform, now }: PushTokenRegistration) {
    await this.prisma.$transaction(async (tx) => {
      // The device now belongs to this session (another account logged in on it).
      await tx.pushToken.deleteMany({ where: { token, sessionId: { not: sessionId } } });
      await tx.pushToken.upsert({
        where: { sessionId },
        create: { id, userId, sessionId, token, platform, createdAt: now, updatedAt: now },
        update: { token, platform, updatedAt: now },
      });
    });
  }

  async removeForSession(sessionId: string) {
    await this.prisma.pushToken.deleteMany({ where: { sessionId } });
  }

  async devicesOf(userIds: readonly string[], now: Date): Promise<PushDevice[]> {
    const rows = await this.prisma.pushToken.findMany({
      where: { userId: { in: [...userIds] }, session: { endedAt: null, expiresAt: { gt: now } }, user: { deletedAt: null } },
      select: { userId: true, sessionId: true, token: true, platform: true, user: { select: { kind: true } } },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((r) => ({ userId: r.userId, sessionId: r.sessionId, token: r.token, platform: r.platform, staff: r.user.kind === 'staff' }));
  }

  async removeTokens(tokens: readonly string[]) {
    await this.prisma.pushToken.deleteMany({ where: { token: { in: [...tokens] } } });
  }
}
