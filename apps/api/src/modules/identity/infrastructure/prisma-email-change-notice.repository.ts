import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../shared/infrastructure/prisma/prisma.service.js';
import type { EmailChangeNoticeRepository } from '../application/ports/email-change-notice.repository.js';

@Injectable()
export class PrismaEmailChangeNoticeRepository implements EmailChangeNoticeRepository {
  constructor(private readonly prisma: PrismaService) {}

  async find(id: string) {
    const row = await this.prisma.emailChangeNotice.findUnique({ where: { id } });
    return row && { id: row.id, userId: row.userId, oldEmail: row.oldEmail, sentAt: row.sentAt };
  }

  async markSent(id: string, now: Date) {
    await this.prisma.emailChangeNotice.updateMany({ where: { id, sentAt: null }, data: { sentAt: now, oldEmail: null } });
  }
}
