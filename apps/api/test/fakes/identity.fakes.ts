import type { AccountDeletionBlocker, ProviderMemberRole, UserKind, VerificationPurpose } from '@sernus/contracts';
import { AddressBook, type SavedAddressProps } from '../../src/modules/identity/domain/address-book.js';
import type { AddressBookRepository } from '../../src/modules/identity/application/ports/address-book.repository.js';
import type { SavedProviderRepository } from '../../src/modules/identity/application/ports/saved-provider.repository.js';
import type { AccountDeletionChecks } from '../../src/modules/identity/application/ports/account-deletion-checks.port.js';
import type {
  PushTokenRegistration,
  PushTokenRepository,
} from '../../src/modules/identity/application/ports/push-token.repository.js';
import type { DomainEvent } from '../../src/shared/domain/index.js';
import type { AdminAuditLog, AdminAuditRecord } from '../../src/shared/application/admin-audit.port.js';
import type { Clock } from '../../src/shared/application/clock.js';
import type { CodeGenerator } from '../../src/modules/identity/application/ports/code-generator.port.js';
import type { PasswordHasher } from '../../src/modules/identity/application/ports/password-hasher.port.js';
import type {
  EmailChangeNotice,
  SeenEmail,
  SupportSearch,
  UserAccountRepository,
} from '../../src/modules/identity/application/ports/user-account.repository.js';
import type { EmailChangeNoticeRepository } from '../../src/modules/identity/application/ports/email-change-notice.repository.js';
import type { MembershipLookup } from '../../src/shared/application/access/membership-lookup.port.js';
import type {
  AccessTokenClaims,
  AccessTokenSigner,
} from '../../src/modules/identity/application/ports/access-token-signer.port.js';
import type { SessionRepository } from '../../src/modules/identity/application/ports/session.repository.js';
import { Session, type RefreshTokenProps, type SessionEndReason } from '../../src/modules/identity/domain/session.js';
import { ConflictError, ForbiddenError, RuleViolationError, UnauthorizedError } from '../../src/shared/domain/index.js';
import type {
  VerificationMessage,
  VerificationSender,
} from '../../src/modules/identity/application/ports/verification-sender.port.js';
import { User, type CustomerWarningRecord } from '../../src/modules/identity/domain/user.js';
import { EmailLink, type EmailLinkPurpose } from '../../src/modules/identity/domain/email-link.js';
import type { EmailLinkRepository } from '../../src/modules/identity/application/ports/email-link.repository.js';
import type {
  EmailChangeNoticeMessage,
  EmailLinkMessage,
  EmailSender,
} from '../../src/modules/identity/application/ports/email-sender.port.js';
import { VerificationCode } from '../../src/modules/identity/domain/verification-code.js';

/** In-memory UserAccountRepository: stores snapshots, so tests see only what was saved. */
export class InMemoryUserAccounts implements UserAccountRepository {
  readonly users = new Map<string, ReturnType<User['props']>>();
  readonly codes = new Map<string, ReturnType<VerificationCode['props']>>();
  readonly outbox: DomainEvent[] = [];
  /** Admin log entries written with a change (same transaction in Postgres). */
  readonly audits: AdminAuditRecord[] = [];
  readonly notices = new Map<string, Omit<EmailChangeNotice, 'oldEmail'> & { oldEmail: string | null; sentAt: Date | null }>();

  add(user: User, ...codes: VerificationCode[]): this {
    this.users.set(user.id, user.props());
    for (const code of codes) this.codes.set(code.id, code.props());
    return this;
  }

  async findById(id: string) {
    const props = this.users.get(id);
    return props ? User.restore(props) : null;
  }

  async findBySignUpToken(tokenHash: string) {
    const props = [...this.users.values()].find((u) => u.signUpTokenHash === tokenHash);
    return props ? User.restore(props) : null;
  }

  async findByPhone(kind: UserKind, phone: string) {
    const props = [...this.users.values()].find((u) => u.kind === kind && u.phone === phone);
    return props ? User.restore(props) : null;
  }

  async findByConfirmedEmail(kind: UserKind, email: string) {
    const props = [...this.users.values()].find((u) => u.kind === kind && u.email === email && u.emailConfirmedAt);
    return props ? User.restore(props) : null;
  }

  async searchForSupport(search: SupportSearch, limit: number) {
    const matches = (u: ReturnType<User['props']>) =>
      'phone' in search
        ? u.phone === search.phone
        : 'email' in search
          ? u.email === search.email || u.pendingEmail === search.email
          : u.name.toLowerCase().includes(search.name.toLowerCase());
    return [...this.users.values()]
      .filter((u) => u.kind !== 'admin' && u.phoneVerifiedAt && matches(u))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .slice(0, limit)
      .map((props) => User.restore(props));
  }

  #codesFor(userId: string, purpose: VerificationPurpose) {
    return [...this.codes.values()]
      .filter((c) => c.userId === userId && c.purpose === purpose)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  }

  async latestCode(userId: string, purpose: VerificationPurpose) {
    const props = this.#codesFor(userId, purpose)[0];
    return props ? VerificationCode.restore(props) : null;
  }

  async codesSince(userId: string, purpose: VerificationPurpose, since: Date) {
    return this.#codesFor(userId, purpose)
      .filter((c) => c.createdAt > since)
      .map((props) => VerificationCode.restore(props));
  }

  async saveLogInAttempt(user: User) {
    const stored = this.users.get(user.id);
    if (stored?.failedLogIns !== user.loadedFailedLogIns) throw new ConflictError('Log-in attempt raced');
    const { failedLogIns, logInLockedUntil } = user.props();
    this.users.set(user.id, { ...stored, failedLogIns, logInLockedUntil });
  }

  async clearLogInAttempts(userId: string, audit: readonly AdminAuditRecord[] = []) {
    const stored = this.users.get(userId);
    if (stored) this.users.set(userId, { ...stored, failedLogIns: 0, logInLockedUntil: null });
    this.audits.push(...audit);
  }

  async appendEvents(events: readonly DomainEvent[], audit: readonly AdminAuditRecord[] = []) {
    this.outbox.push(...events);
    this.audits.push(...audit);
  }

  readonly warnings: (CustomerWarningRecord & { adminId: string | null })[] = [];

  async saveBan(user: User, seenBannedAt: Date | null, audit: readonly AdminAuditRecord[]) {
    const stored = this.users.get(user.id);
    if (!stored || (stored.ban?.at.getTime() ?? null) !== (seenBannedAt?.getTime() ?? null)) throw new ConflictError('The account changed meanwhile; reload it');
    this.#update(user, ['ban']);
    this.audits.push(...audit);
  }

  async saveWarning(user: User, warning: CustomerWarningRecord, adminId: string | null, audit: readonly AdminAuditRecord[]) {
    this.warnings.push({ ...warning, adminId });
    this.outbox.push(...user.pullEvents());
    this.audits.push(...audit);
  }

  async warningsOf(userId: string, limit: number) {
    return this.warnings
      .filter((w) => w.userId === userId)
      .sort((a, b) => b.at.getTime() - a.at.getTime() || b.id.localeCompare(a.id))
      .slice(0, limit)
      .map(({ adminId: _adminId, ...w }) => w);
  }

  async saveSupportEmailChange(user: User, seen: SeenEmail, notice: EmailChangeNotice | null, audit: readonly AdminAuditRecord[]) {
    const stored = this.users.get(user.id);
    const same = stored && stored.email === seen.email && stored.emailConfirmedAt?.getTime() === seen.emailConfirmedAt?.getTime() && stored.pendingEmail === seen.pendingEmail;
    if (!same) throw new ConflictError('The account changed meanwhile; reload it');
    if (notice) this.notices.set(notice.id, { ...notice, sentAt: null });
    this.#update(user, ['email', 'emailConfirmedAt', 'pendingEmail']);
    this.audits.push(...audit);
  }

  async save(user: User, code?: VerificationCode) {
    this.users.set(user.id, user.props());
    if (code) this.codes.set(code.id, code.props());
    this.outbox.push(...user.pullEvents());
  }

  #update(user: User, fields: readonly (keyof ReturnType<User['props']>)[]) {
    const stored = this.users.get(user.id)!;
    const next = user.props();
    this.users.set(user.id, { ...stored, ...Object.fromEntries(fields.map((f) => [f, next[f]])) });
    this.outbox.push(...user.pullEvents());
  }

  async saveProfile(user: User) {
    this.#update(user, ['name', 'locale', 'email', 'pendingEmail']);
  }

  async savePassword(user: User) {
    this.#update(user, ['passwordHash']);
  }

  async saveCode(code: VerificationCode) {
    this.codes.set(code.id, code.props());
  }

  async savePhoneChange(user: User, code: VerificationCode) {
    const { kind, phone } = user.props();
    const holder = [...this.users.values()].find((u) => u.id !== user.id && u.kind === kind && u.phone === phone);
    if (holder?.phoneVerifiedAt) throw new RuleViolationError('PHONE_TAKEN', 'This phone already has an account');
    if (this.users.get(user.id)?.ban) throw new ForbiddenError('A suspended account can’t change its phone', 'CUSTOMER_BANNED');
    if (holder) this.users.delete(holder.id);
    this.codes.set(code.id, code.props());
    this.#update(user, ['phone']);
  }

  /** Deleted accounts: gone from `users` (finds skip them), their ids kept here. */
  readonly deleted = new Set<string>();

  /** Set to see sessions end with the account, as they do in the same Postgres transaction. */
  sessions?: InMemorySessions;

  async delete(user: User, audit: readonly AdminAuditRecord[] = [], options: { unlessBanned?: boolean } = {}) {
    if (options.unlessBanned && this.users.get(user.id)?.ban) {
      throw new RuleViolationError('ACCOUNT_DELETION_BLOCKED', 'The account cannot be deleted yet', { reason: 'banned' });
    }
    const events = user.pullEvents();
    this.audits.push(...audit);
    for (const [id, n] of this.notices) if (n.userId === user.id) this.notices.delete(id);
    for (let i = this.warnings.length - 1; i >= 0; i--) if (this.warnings[i]!.userId === user.id) this.warnings.splice(i, 1);
    await this.sessions?.endAllForUser(user.id, 'account_deleted', events[0]!.occurredAt);
    this.users.delete(user.id);
    this.deleted.add(user.id);
    for (const [id, code] of this.codes) if (code.userId === user.id) this.codes.delete(id);
    this.outbox.push(...events);
  }
}

/** Records messages; channels listed in `failing` refuse them. */
export class FakeVerificationSender implements VerificationSender {
  readonly sent: VerificationMessage[] = [];
  readonly failing = new Set<VerificationMessage['channel']>();

  async send(message: VerificationMessage) {
    if (this.failing.has(message.channel)) return false;
    this.sent.push(message);
    return true;
  }

  lastCodeTo(phone: string): string | undefined {
    return [...this.sent].reverse().find((m) => m.to === phone)?.code;
  }
}

export const fixedCodes = (...codes: string[]): CodeGenerator => {
  let i = 0;
  return { generate: () => codes[Math.min(i++, codes.length - 1)]! };
};

/** Not a real hash: tests only check it was used. */
export const fakeHasher: PasswordHasher = {
  hash: async (password) => `hashed:${password}`,
  verify: async (hash, password) => hash === `hashed:${password}`,
};

export class FakeClock implements Clock {
  constructor(private current: Date) {}
  now() {
    return this.current;
  }
  advanceMinutes(minutes: number) {
    this.current = new Date(this.current.getTime() + minutes * 60_000);
  }
  set(now: Date) {
    this.current = now;
  }
}

/** In-memory SessionRepository: snapshots, like InMemoryUserAccounts. */
export class InMemorySessions implements SessionRepository {
  readonly sessions = new Map<string, ReturnType<Session['props']>>();
  readonly tokens = new Map<string, RefreshTokenProps>();

  async findByRefreshToken(tokenHash: string) {
    const token = [...this.tokens.values()].find((t) => t.tokenHash === tokenHash);
    const session = token && this.sessions.get(token.sessionId);
    return token && session ? { session: Session.restore(session), token: { ...token } } : null;
  }

  async start(session: Session, token: RefreshTokenProps) {
    this.sessions.set(session.id, session.props());
    this.tokens.set(token.id, { ...token });
  }

  async rotate(session: Session, used: RefreshTokenProps, next: RefreshTokenProps) {
    if (this.tokens.get(used.id)?.usedAt) throw new ConflictError('Refresh token raced');
    const stored = this.sessions.get(session.id);
    if (!stored || stored.endedAt) throw new UnauthorizedError('SESSION_ENDED', 'Log in again');
    const { lastUsedAt, expiresAt } = session.props();
    this.tokens.set(used.id, { ...used });
    this.sessions.set(session.id, { ...stored, lastUsedAt, expiresAt });
    this.tokens.set(next.id, { ...next });
  }

  async findById(id: string) {
    const session = this.sessions.get(id);
    return session ? Session.restore(session) : null;
  }

  async save(session: Session) {
    const { endedAt, endReason } = session.props();
    const stored = this.sessions.get(session.id);
    if (endedAt && stored && !stored.endedAt) this.sessions.set(session.id, { ...stored, endedAt, endReason });
  }

  async endAllForUser(userId: string, reason: SessionEndReason, now: Date) {
    for (const [id, s] of this.sessions) {
      if (s.userId === userId && !s.endedAt) this.sessions.set(id, { ...s, endedAt: now, endReason: reason });
    }
  }

  async endOthers(userId: string, keepSessionId: string, reason: SessionEndReason, now: Date) {
    for (const [id, s] of this.sessions) {
      if (s.userId === userId && id !== keepSessionId && !s.endedAt) this.sessions.set(id, { ...s, endedAt: now, endReason: reason });
    }
  }

  forUser(userId: string) {
    return [...this.sessions.values()].filter((s) => s.userId === userId);
  }
}

/** Access tokens that spell out their claims and expiry (`access:user:kind:session:expMs`), so tests can read and forge them. */
export class FakeAccessTokenSigner implements AccessTokenSigner {
  constructor(private readonly clock: Clock) {}

  async sign(claims: AccessTokenClaims) {
    const expiresAt = new Date(this.clock.now().getTime() + 15 * 60_000);
    return { token: `access:${claims.userId}:${claims.kind}:${claims.sessionId}:${expiresAt.getTime()}`, expiresAt };
  }

  async verify(token: string): Promise<AccessTokenClaims> {
    const [prefix, userId, kind, sessionId, exp] = token.split(':');
    if (prefix !== 'access' || !userId || (kind !== 'customer' && kind !== 'staff') || !sessionId || !exp) {
      throw new UnauthorizedError('UNAUTHENTICATED', 'Log in');
    }
    if (this.clock.now().getTime() >= Number(exp)) throw new UnauthorizedError('ACCESS_TOKEN_EXPIRED', 'Refresh');
    return { userId, kind, sessionId };
  }
}

/** In-memory EmailLinkRepository sharing the user map of `accounts`, like the one transaction in Postgres. */
export class InMemoryEmailLinks implements EmailLinkRepository {
  readonly links = new Map<string, ReturnType<EmailLink['props']>>();

  constructor(private readonly accounts: InMemoryUserAccounts) {}

  async findByTokenHash(tokenHash: string) {
    const props = [...this.links.values()].find((l) => l.tokenHash === tokenHash);
    return props ? EmailLink.restore(props) : null;
  }

  #of(userId: string, purpose: EmailLinkPurpose) {
    return [...this.links.values()]
      .filter((l) => l.userId === userId && l.purpose === purpose)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id));
  }

  async newest(userId: string, purpose: EmailLinkPurpose) {
    const props = this.#of(userId, purpose)[0];
    return props ? EmailLink.restore(props) : null;
  }

  async sentSince(userId: string, purpose: EmailLinkPurpose, since: Date) {
    return this.#of(userId, purpose)
      .filter((l) => l.sentAt && l.sentAt > since)
      .map((props) => EmailLink.restore(props));
  }

  async sentForEvent(eventId: string) {
    return [...this.links.values()].some((l) => l.eventId === eventId && l.sentAt);
  }

  async create(link: EmailLink) {
    this.links.set(link.id, link.props());
  }

  async markSent(link: EmailLink) {
    this.links.set(link.id, link.props());
  }

  async expireUnused(userId: string, purpose: EmailLinkPurpose, now: Date) {
    for (const [id, l] of this.links) if (l.userId === userId && l.purpose === purpose && !l.usedAt) this.links.set(id, { ...l, usedAt: now });
  }

  async useWith(user: User, link: EmailLink) {
    if (this.links.get(link.id)?.usedAt) throw new UnauthorizedError('EMAIL_LINK_EXPIRED', 'Link raced');
    const { kind, email, emailConfirmedAt } = user.props();
    const taken = [...this.accounts.users.values()].some(
      (u) => u.id !== user.id && u.kind === kind && u.email === email && u.emailConfirmedAt && emailConfirmedAt,
    );
    if (taken) throw new RuleViolationError('EMAIL_TAKEN', 'Email confirmed by another account');
    this.links.set(link.id, link.props());
    this.accounts.users.set(user.id, user.props());
  }
}

/** Records emails (with their tokens, so tests can open the links); `failNext` makes the next send throw. */
export class FakeEmailSender implements EmailSender {
  readonly sent: EmailLinkMessage[] = [];
  failNext = false;

  async send(message: EmailLinkMessage) {
    if (this.failNext) {
      this.failNext = false;
      throw new Error('provider refused');
    }
    this.sent.push(message);
  }

  readonly notices: EmailChangeNoticeMessage[] = [];

  async sendNotice(message: EmailChangeNoticeMessage) {
    if (this.failNext) {
      this.failNext = false;
      throw new Error('provider refused');
    }
    this.notices.push(message);
  }

  lastTokenTo(email: string, purpose: EmailLinkMessage['purpose']): string | undefined {
    return [...this.sent].reverse().find((m) => m.to === email && m.purpose === purpose)?.token;
  }
}

/** In-memory AddressBookRepository: books are snapshots; `change` writes only what the book reports. */
export class InMemoryAddressBooks implements AddressBookRepository {
  readonly rows = new Map<string, SavedAddressProps>();

  async read(userId: string) {
    return AddressBook.restore(userId, [...this.rows.values()].filter((a) => a.userId === userId));
  }

  async change<T>(userId: string, change: (book: AddressBook) => T): Promise<T> {
    const book = await this.read(userId);
    const result = change(book);
    const { created, updated, deleted } = book.changes();
    for (const id of deleted) this.rows.delete(id);
    for (const a of [...created, ...updated]) this.rows.set(a.id, a);
    return result;
  }
}

export class InMemorySavedProviders implements SavedProviderRepository {
  readonly rows: { userId: string; orgId: string; at: Date }[] = [];

  async save(userId: string, orgId: string, at: Date) {
    if (!this.rows.some((r) => r.userId === userId && r.orgId === orgId)) this.rows.push({ userId, orgId, at });
  }

  async remove(userId: string, orgId: string) {
    const i = this.rows.findIndex((r) => r.userId === userId && r.orgId === orgId);
    if (i >= 0) this.rows.splice(i, 1);
  }

  async list(userId: string) {
    return this.rows.filter((r) => r.userId === userId).sort((a, b) => b.at.getTime() - a.at.getTime()).map((r) => r.orgId);
  }

  async among(userId: string, orgIds: readonly string[]) {
    return this.rows.filter((r) => r.userId === userId && orgIds.includes(r.orgId)).map((r) => r.orgId);
  }
}

export class InMemoryPushTokens implements PushTokenRepository {
  readonly rows = new Map<string, PushTokenRegistration>();

  async register(registration: PushTokenRegistration) {
    for (const [sessionId, row] of this.rows) if (row.token === registration.token) this.rows.delete(sessionId);
    this.rows.set(registration.sessionId, { ...registration });
  }

  async removeForSession(sessionId: string) {
    this.rows.delete(sessionId);
  }

  /** Staff accounts and ended sessions, for devicesOf. */
  readonly staff = new Set<string>();
  readonly ended = new Set<string>();

  async devicesOf(userIds: readonly string[]) {
    return [...this.rows.values()]
      .filter((r) => userIds.includes(r.userId) && !this.ended.has(r.sessionId))
      .map((r) => ({ userId: r.userId, sessionId: r.sessionId, token: r.token, platform: r.platform, staff: this.staff.has(r.userId) }));
  }

  async removeTokens(tokens: readonly string[]) {
    for (const [sessionId, row] of this.rows) if (tokens.includes(row.token)) this.rows.delete(sessionId);
  }
}

/** Deletion blockers by user id; none by default. */
export class FakeDeletionChecks implements AccountDeletionChecks {
  readonly blockers = new Map<string, AccountDeletionBlocker>();

  async blockerFor({ userId }: { userId: string }) {
    return this.blockers.get(userId) ?? null;
  }
}

/** Records admin log entries in order. */
export class InMemoryAdminAuditLog implements AdminAuditLog {
  readonly entries: AdminAuditRecord[] = [];

  async record(entry: AdminAuditRecord) {
    this.entries.push({ ...entry });
  }

  actions() {
    return this.entries.map((e) => e.action);
  }
}

/** Notices kept on `accounts.notices`, as they share the identity schema's transaction. */
export class InMemoryEmailChangeNotices implements EmailChangeNoticeRepository {
  constructor(private readonly accounts: InMemoryUserAccounts) {}

  async find(id: string) {
    const n = this.accounts.notices.get(id);
    return n ? { id: n.id, userId: n.userId, oldEmail: n.oldEmail, sentAt: n.sentAt } : null;
  }

  async markSent(id: string, now: Date) {
    const n = this.accounts.notices.get(id);
    if (n) this.accounts.notices.set(id, { ...n, oldEmail: null, sentAt: now });
  }
}

export class FakeMemberships implements MembershipLookup {
  readonly #rows = new Map<string, { orgId: string; role: ProviderMemberRole }>();

  set(userId: string, membership: { orgId: string; role: ProviderMemberRole }) {
    this.#rows.set(userId, membership);
  }

  async findActive(userId: string) {
    return this.#rows.get(userId) ?? null;
  }
}
