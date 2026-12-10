import { Injectable } from '@nestjs/common';
import type { EmailLink as LinkRow } from '../../../generated/prisma/client.js';
import { UnauthorizedError } from '../../../shared/domain/index.js';
import { PrismaService } from '../../../shared/infrastructure/prisma/prisma.service.js';
import type { EmailLinkRepository } from '../application/ports/email-link.repository.js';
import { EmailLink, type EmailLinkPurpose } from '../domain/email-link.js';
import type { User } from '../domain/user.js';
import { translateUniqueViolation } from './prisma-user-account.repository.js';

const toLink = (row: LinkRow): EmailLink => EmailLink.restore({ ...row });

@Injectable()
export class PrismaEmailLinkRepository implements EmailLinkRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findByTokenHash(tokenHash: string) {
    const row = await this.prisma.emailLink.findUnique({ where: { tokenHash } });
    return row ? toLink(row) : null;
  }

  async newest(userId: string, purpose: EmailLinkPurpose) {
    // Ids are UUIDv7, so they break ties within one millisecond in creation order.
    const row = await this.prisma.emailLink.findFirst({ where: { userId, purpose }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
    return row ? toLink(row) : null;
  }

  async sentSince(userId: string, purpose: EmailLinkPurpose, since: Date) {
    const rows = await this.prisma.emailLink.findMany({ where: { userId, purpose, sentAt: { gt: since } } });
    return rows.map(toLink);
  }

  async sentForEvent(eventId: string) {
    return (await this.prisma.emailLink.count({ where: { eventId, sentAt: { not: null } } })) > 0;
  }

  async create(link: EmailLink) {
    await this.prisma.emailLink.create({ data: link.props() });
  }

  async markSent(link: EmailLink) {
    const { id, sentAt } = link.props();
    await this.prisma.emailLink.update({ where: { id }, data: { sentAt } });
  }

  async expireUnused(userId: string, purpose: EmailLinkPurpose, now: Date) {
    await this.prisma.emailLink.updateMany({ where: { userId, purpose, usedAt: null }, data: { usedAt: now } });
  }

  async useWith(user: User, link: EmailLink) {
    const { id, purpose, usedAt } = link.props();
    const { email, pendingEmail, emailConfirmedAt, passwordHash, failedLogIns, logInLockedUntil } = user.props();
    try {
      await this.prisma.$transaction(async (tx) => {
        const { count } = await tx.emailLink.updateMany({ where: { id, usedAt: null }, data: { usedAt } });
        if (count === 0) throw new UnauthorizedError('EMAIL_LINK_EXPIRED', 'This link was just used');
        // Only what the link changes, so a log-in attempt counted meanwhile isn't overwritten by a confirmation.
        const data =
          purpose === 'confirm_email' ? { email, pendingEmail, emailConfirmedAt } : { passwordHash, failedLogIns, logInLockedUntil };
        await tx.user.update({ where: { id: user.id }, data });
      });
    } catch (error) {
      translateUniqueViolation(error);
    }
  }
}
