import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../shared/infrastructure/prisma/prisma.service.js';
import type { PushTokenRegistration, PushTokenRepository } from '../application/ports/push-token.repository.js';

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
}
