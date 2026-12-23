import { Injectable } from '@nestjs/common';
import type { Locale, UserKind, VerificationPurpose } from '@sernus/contracts';
import { Prisma, type User as UserRow, type VerificationCode as CodeRow } from '../../../generated/prisma/client.js';
import type { AdminAuditRecord } from '../../../shared/application/admin-audit.port.js';
import { ConflictError, ForbiddenError, NotFoundError, RuleViolationError, type DomainEvent } from '../../../shared/domain/index.js';
import { AdminAuditWriter } from '../../../shared/infrastructure/admin-audit/admin-audit.writer.js';
import { OutboxWriter } from '../../../shared/infrastructure/outbox/outbox.writer.js';
import { PrismaService } from '../../../shared/infrastructure/prisma/prisma.service.js';
import type { EmailChangeNotice, SeenEmail, SupportSearch, UserAccountRepository } from '../application/ports/user-account.repository.js';
import { User, type CustomerWarningRecord } from '../domain/user.js';
import { VerificationCode } from '../domain/verification-code.js';

/** A row of an account that isn't deleted (every find skips deleted ones). */
export const toUser = (row: UserRow): User => {
  if (row.deletedAt || row.email === null || row.passwordHash === null || (row.phone === null && row.kind !== 'admin')) {
    throw new Error(`User ${row.id} is deleted`);
  }
  return User.restore({
    id: row.id,
    kind: row.kind,
    phone: row.phone,
    name: row.name,
    email: row.email,
    pendingEmail: row.pendingEmail,
    passwordHash: row.passwordHash,
    locale: row.locale as Locale,
    termsAcceptedAt: row.termsAcceptedAt,
    phoneVerifiedAt: row.phoneVerifiedAt,
    emailConfirmedAt: row.emailConfirmedAt,
    signUpTokenHash: row.signUpTokenHash,
    failedLogIns: row.failedLogIns,
    logInLockedUntil: row.logInLockedUntil,
    ban: row.bannedAt && row.banReason ? { reason: row.banReason, note: row.banNote, at: row.bannedAt } : null,
    createdAt: row.createdAt,
  });
};

/** The user row's columns for a user's props (`ban` is three columns). */
const toRow = (user: User) => {
  const { id, ban, ...fields } = user.props();
  return { id, ...fields, bannedAt: ban?.at ?? null, banReason: ban?.reason ?? null, banNote: ban?.note ?? null };
};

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
    private readonly audit: AdminAuditWriter,
  ) {}

  async findById(id: string) {
    const row = await this.prisma.user.findFirst({ where: { id, deletedAt: null } });
    return row ? toUser(row) : null;
  }

  async findBySignUpToken(tokenHash: string) {
    const row = await this.prisma.user.findFirst({ where: { signUpTokenHash: tokenHash, deletedAt: null } });
    return row ? toUser(row) : null;
  }

  async findByConfirmedEmail(kind: UserKind, email: string) {
    const row = await this.prisma.user.findFirst({ where: { kind, email, emailConfirmedAt: { not: null }, deletedAt: null } });
    return row ? toUser(row) : null;
  }

  async findByPhone(kind: UserKind, phone: string) {
    const row = await this.prisma.user.findUnique({ where: { kind_phone: { kind, phone } } });
    return row ? toUser(row) : null;
  }

  async searchForSupport(search: SupportSearch, limit: number) {
    const match: Prisma.UserWhereInput =
      'phone' in search
        ? { phone: search.phone }
        : 'email' in search
          ? { OR: [{ email: search.email }, { pendingEmail: search.email }] }
          : { name: { contains: search.name, mode: 'insensitive' } };
    const rows = await this.prisma.user.findMany({
      where: { ...match, kind: { in: ['customer', 'staff'] }, phoneVerifiedAt: { not: null }, deletedAt: null },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit,
    });
    return rows.map(toUser);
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

  async clearLogInAttempts(userId: string, audit: readonly AdminAuditRecord[] = []) {
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: userId }, data: { failedLogIns: 0, logInLockedUntil: null } });
      await this.audit.append(tx, audit);
    });
  }

  async appendEvents(events: readonly DomainEvent[], audit: readonly AdminAuditRecord[] = []) {
    await this.prisma.$transaction(async (tx) => {
      await this.outbox.append(tx, events);
      await this.audit.append(tx, audit);
    });
  }

  async saveBan(user: User, seenBannedAt: Date | null, audit: readonly AdminAuditRecord[]) {
    const { id, ban } = user.props();
    await this.prisma.$transaction(async (tx) => {
      // Only over the ban Sernus read: a ban or unban made since (or a deletion) wins, and nothing is written.
      const { count } = await tx.user.updateMany({
        where: { id, deletedAt: null, bannedAt: seenBannedAt },
        data: { bannedAt: ban?.at ?? null, banReason: ban?.reason ?? null, banNote: ban?.note ?? null },
      });
      if (count === 0) throw new ConflictError('The account changed meanwhile; reload it');
      await this.outbox.append(tx, user.pullEvents());
      await this.audit.append(tx, audit);
    });
  }

  async saveWarning(user: User, warning: CustomerWarningRecord, adminId: string | null, audit: readonly AdminAuditRecord[]) {
    await this.prisma.$transaction(async (tx) => {
      const { id, userId, reason, note, at } = warning;
      await tx.customerWarning.create({ data: { id, userId, reason, note, adminId, createdAt: at } });
      await this.outbox.append(tx, user.pullEvents());
      await this.audit.append(tx, audit);
    });
  }

  async warningsOf(userId: string, limit: number) {
    const rows = await this.prisma.customerWarning.findMany({ where: { userId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: limit });
    return rows.map((r) => ({ id: r.id, userId: r.userId, reason: r.reason, note: r.note, at: r.createdAt }));
  }

  async saveSupportEmailChange(user: User, seen: SeenEmail, notice: EmailChangeNotice | null, audit: readonly AdminAuditRecord[]) {
    const { id, email, emailConfirmedAt, pendingEmail } = user.props();
    await this.prisma.$transaction(async (tx) => {
      // Only over what Sernus read: a change made since (or a deletion) wins, and nothing is written.
      const { count } = await tx.user.updateMany({
        where: { id, deletedAt: null, email: seen.email, emailConfirmedAt: seen.emailConfirmedAt, pendingEmail: seen.pendingEmail },
        data: { email, emailConfirmedAt, pendingEmail },
      });
      if (count === 0) throw new ConflictError('The account changed meanwhile; reload it');
      if (notice) await tx.emailChangeNotice.create({ data: { ...notice, sentAt: null } });
      await this.outbox.append(tx, user.pullEvents());
      await this.audit.append(tx, audit);
    });
  }

  async saveProfile(user: User) {
    const { id, name, locale, email, pendingEmail } = user.props();
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id }, data: { name, locale, email, pendingEmail } });
      await this.outbox.append(tx, user.pullEvents());
    });
  }

  async savePassword(user: User) {
    const { id, passwordHash } = user.props();
    await this.prisma.user.update({ where: { id }, data: { passwordHash } });
  }

  async saveCode(code: VerificationCode) {
    await this.prisma.$transaction(async (tx) => saveCode(tx, code));
  }

  async savePhoneChange(user: User, code: VerificationCode) {
    const { id, kind, phone } = user.props();
    try {
      await this.prisma.$transaction(async (tx) => {
        await saveCode(tx, code);
        // An unverified sign-up holding the number loses it: nobody proved they own it.
        await tx.user.deleteMany({ where: { kind, phone, phoneVerifiedAt: null, id: { not: id } } });
        const { count } = await tx.user.updateMany({ where: { id, bannedAt: null }, data: { phone } });
        if (count === 0) throw new ForbiddenError('A suspended account can’t change its phone', 'CUSTOMER_BANNED');
        await this.outbox.append(tx, user.pullEvents());
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new RuleViolationError('PHONE_TAKEN', 'This phone already has an account');
      }
      throw error;
    }
  }

  async delete(user: User, audit: readonly AdminAuditRecord[] = [], options: { unlessBanned?: boolean } = {}) {
    const { id } = user.props();
    const events = user.pullEvents();
    const now = events[0]?.occurredAt ?? new Date();
    await this.prisma.$transaction(async (tx) => {
      // First, and only while not banned when the customer deletes it themselves: a ban landing meanwhile wins.
      const { count } = await tx.user.updateMany({
        where: { id, deletedAt: null, ...(options.unlessBanned ? { bannedAt: null } : {}) },
        data: {
          name: '',
          phone: null,
          email: null,
          pendingEmail: null,
          emailConfirmedAt: null,
          passwordHash: null,
          signUpTokenHash: null,
          failedLogIns: 0,
          logInLockedUntil: null,
          bannedAt: null,
          banReason: null,
          banNote: null,
          deletedAt: now,
        },
      });
      if (count === 0) {
        const row = await tx.user.findUnique({ where: { id }, select: { deletedAt: true } });
        if (row && !row.deletedAt && options.unlessBanned) throw new RuleViolationError('ACCOUNT_DELETION_BLOCKED', 'The account cannot be deleted yet', { reason: 'banned' });
        throw new NotFoundError('Account not found');
      }
      await tx.session.updateMany({ where: { userId: id, endedAt: null }, data: { endedAt: now, endReason: 'account_deleted' } });
      await tx.pushToken.deleteMany({ where: { userId: id } });
      await tx.savedAddress.deleteMany({ where: { userId: id } });
      await tx.savedProvider.deleteMany({ where: { userId: id } });
      await tx.verificationCode.deleteMany({ where: { userId: id } });
      await tx.emailLink.deleteMany({ where: { userId: id } });
      await tx.emailChangeNotice.deleteMany({ where: { userId: id } });
      await tx.customerWarning.deleteMany({ where: { userId: id } });
      await this.outbox.append(tx, events);
      await this.audit.append(tx, audit);
    });
  }

  async save(user: User, code?: VerificationCode) {
    const { id, ...fields } = toRow(user);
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
