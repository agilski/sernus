import { Injectable } from '@nestjs/common';
import type { Locale, UserKind, VerificationPurpose } from '@sernus/contracts';
import { Prisma, type User as UserRow, type VerificationCode as CodeRow } from '../../../generated/prisma/client.js';
import { ConflictError, RuleViolationError, type DomainEvent } from '../../../shared/domain/index.js';
import { OutboxWriter } from '../../../shared/infrastructure/outbox/outbox.writer.js';
import { PrismaService } from '../../../shared/infrastructure/prisma/prisma.service.js';
import type { UserAccountRepository } from '../application/ports/user-account.repository.js';
import { User } from '../domain/user.js';
import { VerificationCode } from '../domain/verification-code.js';

export const toUser = (row: UserRow): User =>
  User.restore({
    id: row.id,
    kind: row.kind,
    phone: row.phone,
    name: row.name,
    email: row.email,
    passwordHash: row.passwordHash,
    locale: row.locale as Locale,
    termsAcceptedAt: row.termsAcceptedAt,
    phoneVerifiedAt: row.phoneVerifiedAt,
    emailConfirmedAt: row.emailConfirmedAt,
    signUpTokenHash: row.signUpTokenHash,
    failedLogIns: row.failedLogIns,
    logInLockedUntil: row.logInLockedUntil,
    createdAt: row.createdAt,
  });

const toCode = (row: CodeRow): VerificationCode => VerificationCode.restore({ ...row });

/** A unique index said no: two sign-ups raced for the phone, or the email is confirmed by another account. */
export const translateUniqueViolation = (error: unknown): never => {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
    if (JSON.stringify(error.meta ?? {}).includes('email')) {
      throw new RuleViolationError('EMAIL_TAKEN', 'This email already has an account');
    }
    throw new ConflictError('Another sign-up for this phone is in progress');
  }
  throw error;
};

/**
 * Inserts a new code, or updates one only if its row still has the tries and use it was read
 * with. Otherwise another request got there first: the whole save rolls back with 409, so every
 * guess at a code is counted once and only one request can use it.
 */
const saveCode = async (tx: Prisma.TransactionClient, code: VerificationCode) => {
  const { id, ...fields } = code.props();
  if (!code.loaded) {
    await tx.verificationCode.create({ data: { id, ...fields } });
    return;
  }
  const { count } = await tx.verificationCode.updateMany({
    where: { id, attempts: code.loaded.attempts, consumedAt: code.loaded.consumedAt },
    data: fields,
  });
  if (count === 0) throw new ConflictError('This code was just tried by another request: try again');
};

@Injectable()
export class PrismaUserAccountRepository implements UserAccountRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly outbox: OutboxWriter,
  ) {}

  async findById(id: string) {
    const row = await this.prisma.user.findUnique({ where: { id } });
    return row ? toUser(row) : null;
  }

  async findBySignUpToken(tokenHash: string) {
    const row = await this.prisma.user.findUnique({ where: { signUpTokenHash: tokenHash } });
    return row ? toUser(row) : null;
  }

  async findByConfirmedEmail(kind: UserKind, email: string) {
    const row = await this.prisma.user.findFirst({ where: { kind, email, emailConfirmedAt: { not: null } } });
    return row ? toUser(row) : null;
  }

  async findByPhone(kind: UserKind, phone: string) {
    const row = await this.prisma.user.findUnique({ where: { kind_phone: { kind, phone } } });
    return row ? toUser(row) : null;
  }

  async latestCode(userId: string, purpose: VerificationPurpose) {
    const row = await this.prisma.verificationCode.findFirst({ where: { userId, purpose }, orderBy: { createdAt: 'desc' } });
    return row ? toCode(row) : null;
  }

  async codesSince(userId: string, purpose: VerificationPurpose, since: Date) {
    const rows = await this.prisma.verificationCode.findMany({
      where: { userId, purpose, createdAt: { gt: since } },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(toCode);
  }

  async saveLogInAttempt(user: User) {
    const { id, failedLogIns, logInLockedUntil } = user.props();
    const { count } = await this.prisma.user.updateMany({
      where: { id, failedLogIns: user.loadedFailedLogIns },
      data: { failedLogIns, logInLockedUntil },
    });
    if (count === 0) throw new ConflictError('Another log-in attempt was just made: try again');
  }

  async clearLogInAttempts(userId: string) {
    await this.prisma.user.update({ where: { id: userId }, data: { failedLogIns: 0, logInLockedUntil: null } });
  }

  async appendEvents(events: readonly DomainEvent[]) {
    await this.prisma.$transaction(async (tx) => this.outbox.append(tx, events));
  }

  async save(user: User, code?: VerificationCode) {
    const { id, ...fields } = user.props();
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.user.upsert({ where: { id }, create: { id, ...fields }, update: fields });
        if (code) await saveCode(tx, code);
        await this.outbox.append(tx, user.pullEvents());
      });
    } catch (error) {
      translateUniqueViolation(error);
    }
  }
}
