import { Injectable } from '@nestjs/common';
import type { RefreshToken as TokenRow, Session as SessionRow } from '../../../generated/prisma/client.js';
import { ConflictError } from '../../../shared/domain/index.js';
import { PrismaService } from '../../../shared/infrastructure/prisma/prisma.service.js';
import type { SessionRepository } from '../application/ports/session.repository.js';
import { Session, type RefreshTokenProps, type SessionEndReason } from '../domain/session.js';

const toSession = (row: SessionRow): Session => Session.restore({ ...row });
const toToken = ({ id, sessionId, tokenHash, createdAt, usedAt }: TokenRow): RefreshTokenProps => ({
  id,
  sessionId,
  tokenHash,
  createdAt,
  usedAt,
});

@Injectable()
export class PrismaSessionRepository implements SessionRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findByRefreshToken(tokenHash: string) {
    const row = await this.prisma.refreshToken.findUnique({ where: { tokenHash }, include: { session: true } });
    return row ? { session: toSession(row.session), token: toToken(row) } : null;
  }

  async findById(id: string) {
    const row = await this.prisma.session.findUnique({ where: { id } });
    return row ? toSession(row) : null;
  }

  async start(session: Session, token: RefreshTokenProps) {
    await this.prisma.$transaction(async (tx) => {
      await tx.session.create({ data: session.props() });
      await tx.refreshToken.create({ data: token });
    });
  }

  async rotate(session: Session, used: RefreshTokenProps, next: RefreshTokenProps) {
    const { id, ...fields } = session.props();
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.refreshToken.updateMany({ where: { id: used.id, usedAt: null }, data: { usedAt: used.usedAt } });
      if (count === 0) throw new ConflictError('This refresh token was just used by another request');
      await tx.session.update({ where: { id }, data: fields });
      await tx.refreshToken.create({ data: next });
    });
  }

  async save(session: Session) {
    const { id, ...fields } = session.props();
    await this.prisma.session.update({ where: { id }, data: fields });
  }

  async endAllForUser(userId: string, reason: SessionEndReason, now: Date) {
    await this.prisma.session.updateMany({ where: { userId, endedAt: null }, data: { endedAt: now, endReason: reason } });
  }
}
