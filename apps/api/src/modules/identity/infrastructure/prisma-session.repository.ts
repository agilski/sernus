import { Inject, Injectable } from '@nestjs/common';
import { rooms } from '@sernus/contracts';
import type { Prisma, RefreshToken as TokenRow, Session as SessionRow } from '../../../generated/prisma/client.js';
import { ConflictError, UnauthorizedError } from '../../../shared/domain/index.js';
import { REALTIME, type Realtime } from '../../../shared/application/realtime.port.js';
import { PrismaService } from '../../../shared/infrastructure/prisma/prisma.service.js';
import type { SessionRepository } from '../application/ports/session.repository.js';
import { Session, type RefreshTokenProps, type SessionEndReason } from '../domain/session.js';

const toSession = (row: SessionRow): Session => Session.restore({ ...row, endReason: row.endReason as SessionEndReason | null });
const toToken = ({ id, sessionId, tokenHash, createdAt, usedAt }: TokenRow): RefreshTokenProps => ({
  id,
  sessionId,
  tokenHash,
  createdAt,
  usedAt,
});

/** Ending a session also drops its sockets (roadmap 7.1), so log out is instant there too. */
@Injectable()
export class PrismaSessionRepository implements SessionRepository {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(REALTIME) private readonly realtime: Realtime,
  ) {}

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
    const { id, lastUsedAt, expiresAt } = session.props();
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.refreshToken.updateMany({ where: { id: used.id, usedAt: null }, data: { usedAt: used.usedAt } });
      if (count === 0) throw new ConflictError('This refresh token was just used by another request');
      // Only an active session slides: one ended since it was read (log out of all devices at the
      // same moment) stays ended, and the transaction rolls back.
      const slid = await tx.session.updateMany({ where: { id, endedAt: null }, data: { lastUsedAt, expiresAt } });
      if (slid.count === 0) throw new UnauthorizedError('SESSION_ENDED', 'Log in again');
      await tx.refreshToken.create({ data: next });
    });
  }

  async save(session: Session) {
    // Only ending is saved, and only once: never writes an ended session back as active.
    const { id, endedAt, endReason } = session.props();
    if (!endedAt) return;
    await this.prisma.$transaction([
      this.prisma.session.updateMany({ where: { id, endedAt: null }, data: { endedAt, endReason } }),
      // A logged-out device gets no more pushes.
      this.prisma.pushToken.deleteMany({ where: { sessionId: id } }),
    ]);
    this.realtime.disconnect(rooms.session(id));
  }

  async endAllForUser(userId: string, reason: SessionEndReason, now: Date) {
    await this.#end({ userId, endedAt: null }, reason, now);
  }

  async endOthers(userId: string, keepSessionId: string, reason: SessionEndReason, now: Date) {
    await this.#end({ userId, endedAt: null, id: { not: keepSessionId } }, reason, now);
  }

  async #end(where: Prisma.SessionWhereInput, reason: SessionEndReason, now: Date) {
    const ended = await this.prisma.$transaction(async (tx) => {
      const ending = await tx.session.findMany({ where, select: { id: true } });
      const ids = ending.map((s) => s.id);
      await tx.session.updateMany({ where: { id: { in: ids }, endedAt: null }, data: { endedAt: now, endReason: reason } });
      await tx.pushToken.deleteMany({ where: { sessionId: { in: ids } } });
      return ids;
    });
    for (const id of ended) this.realtime.disconnect(rooms.session(id));
  }
}
