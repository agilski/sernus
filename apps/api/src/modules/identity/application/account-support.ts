import { Inject, Injectable } from '@nestjs/common';
import {
  maskEmail,
  maskPhone,
  normalizeIndonesianPhone,
  supportCheckAllowed,
  type AdminAccountQuery,
  type AdminAccountSummary,
  type AdminAccountView,
  type AdminBanRequest,
  type AdminWarnRequest,
  type AdminChangeEmailRequest,
  type AdminResendLinkRequest,
  type AdminRevealRequest,
  type AdminRevealedContact,
  type AdminSupportRequest,
  type SupportAction,
  type SupportCheck,
} from '@sernus/contracts';
import { MEMBERSHIP_LOOKUP, type MembershipLookup } from '../../../shared/application/access/membership-lookup.port.js';
import { ADMIN_AUDIT_LOG, type AdminAuditLog, type AdminAuditRecord } from '../../../shared/application/admin-audit.port.js';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { NotFoundError, RuleViolationError, newId } from '../../../shared/domain/index.js';
import type { User } from '../domain/user.js';
import { assertCanSendLink } from './email-link-limits.js';
import { ACCOUNT_DELETION_CHECKS, type AccountDeletionChecks } from './ports/account-deletion-checks.port.js';
import { EMAIL_LINK_REPOSITORY, type EmailLinkRepository } from './ports/email-link.repository.js';
import { USER_ACCOUNT_REPOSITORY, type SupportSearch, type UserAccountRepository } from './ports/user-account.repository.js';

const SEARCH_LIMIT = 50;
/** How many warnings the account page shows, newest first. */
const ACCOUNT_WARNINGS = 50;

type SupportKind = 'customer' | 'staff';

const searchFor = (q: string): SupportSearch => {
  const phone = normalizeIndonesianPhone(q);
  if (phone) return { phone };
  if (q.includes('@')) return { email: q.toLowerCase() };
  return { name: q };
};

const summaryOf = (user: User): AdminAccountSummary => {
  const { id, kind, name, phone, email, createdAt } = user.props();
  return {
    id,
    kind: kind as SupportKind,
    name,
    phone: phone && maskPhone(phone),
    email: maskEmail(email),
    createdAt: createdAt.toISOString(),
  };
};

/**
 * Account support (S01 Accounts, 13.3): Sernus finds a customer or staff account and helps someone
 * who can't help themselves: unlock log in, move the email, send a link again, delete the account.
 * Contacts are shown masked; `reveal` shows one in full, logged with its reason. Every action needs
 * a check code (how Sernus knew who was asking) and is written to the admin log with the change.
 */
@Injectable()
export class AccountSupportUseCase {
  constructor(
    @Inject(USER_ACCOUNT_REPOSITORY) private readonly accounts: UserAccountRepository,
    @Inject(EMAIL_LINK_REPOSITORY) private readonly links: EmailLinkRepository,
    @Inject(ACCOUNT_DELETION_CHECKS) private readonly checks: AccountDeletionChecks,
    @Inject(MEMBERSHIP_LOOKUP) private readonly memberships: MembershipLookup,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(ADMIN_AUDIT_LOG) private readonly auditLog: AdminAuditLog,
  ) {}

  async search({ q }: AdminAccountQuery): Promise<AdminAccountSummary[]> {
    return (await this.accounts.searchForSupport(searchFor(q), SEARCH_LIMIT)).map(summaryOf);
  }

  async get(id: string): Promise<AdminAccountView> {
    return this.#view(await this.#account(id));
  }

  async unlock(adminId: string, id: string, { check }: AdminSupportRequest): Promise<AdminAccountView> {
    const user = await this.#account(id);
    await this.#assertCheck(user, check, 'unlock');
    const now = this.clock.now();
    user.unlockLogIn(now);
    await this.accounts.clearLogInAttempts(id, [this.#audit(adminId, 'account.unlocked', id, { check }, now)]);
    return this.get(id);
  }

  async changeEmail(adminId: string, id: string, { check, email }: AdminChangeEmailRequest): Promise<AdminAccountView> {
    const user = await this.#account(id);
    await this.#assertCheck(user, check, 'change_email');
    const { kind, email: current } = user.props();
    if (email !== current && (await this.accounts.findByConfirmedEmail(kind, email))) {
      throw new RuleViolationError('EMAIL_TAKEN', 'This email already has an account');
    }
    const now = this.clock.now();
    if (email !== current) await assertCanSendLink(this.links, id, 'confirm_email', now);
    const { emailConfirmedAt, pendingEmail } = user.props();
    const seen = { email: current, emailConfirmedAt, pendingEmail };
    const noticeId = newId();
    const oldEmail = user.changeEmailBySupport(email, noticeId, now);
    const notice = oldEmail ? { id: noticeId, userId: id, oldEmail, createdAt: now } : null;
    const audit = this.#audit(adminId, 'account.email_changed', id, { check, oldEmailNotified: notice !== null }, now);
    await this.accounts.saveSupportEmailChange(user, seen, notice, [audit]);
    return this.get(id);
  }

  async resendLink(adminId: string, id: string, { check, link }: AdminResendLinkRequest): Promise<AdminAccountView> {
    const user = await this.#account(id);
    await this.#assertCheck(user, check, 'resend_link');
    const now = this.clock.now();
    if (link === 'reset_password') user.requestPasswordResetBySupport(now);
    else user.requestEmailConfirmation(now);
    await assertCanSendLink(this.links, id, link, now);
    const action = link === 'reset_password' ? 'account.reset_link_sent' : 'account.confirmation_resent';
    // Only the event and the log entry: the account row isn't rewritten (a log-in attempt counted meanwhile is kept).
    await this.accounts.appendEvents(user.pullEvents(), [this.#audit(adminId, action, id, { check }, now)]);
    return this.get(id);
  }

  async delete(adminId: string, id: string, { check }: AdminSupportRequest): Promise<void> {
    const user = await this.#account(id);
    await this.#assertCheck(user, check, 'delete');
    const { kind } = user.props();
    const reason = await this.checks.blockerFor({ userId: id, kind });
    if (reason) throw new RuleViolationError('ACCOUNT_DELETION_BLOCKED', 'The account cannot be deleted yet', { reason });
    const now = this.clock.now();
    user.delete(now);
    await this.accounts.delete(user, [this.#audit(adminId, 'account.deleted', id, { check }, now)]);
  }

  /** Warn a customer (13.3): kept on the account, told to them (reason in the line, the note in the app only). */
  async warn(adminId: string, id: string, { reason, note }: AdminWarnRequest): Promise<AdminAccountView> {
    const user = await this.#account(id);
    const now = this.clock.now();
    const warning = user.warn({ warningId: newId(), reason, note, now });
    await this.accounts.saveWarning(user, warning, adminId, [this.#audit(adminId, 'account.warned', id, { reason, warningId: warning.id }, now)]);
    return this.get(id);
  }

  /** Ban a customer (13.3): read-only; booking cancels their unconfirmed work on `CustomerBanned`. */
  async ban(adminId: string, id: string, { reason, note }: AdminBanRequest): Promise<AdminAccountView> {
    const user = await this.#account(id);
    const now = this.clock.now();
    user.ban({ reason, note, now });
    await this.accounts.saveBan(user, null, [this.#audit(adminId, 'account.banned', id, { reason }, now)]);
    return this.get(id);
  }

  async unban(adminId: string, id: string): Promise<AdminAccountView> {
    const user = await this.#account(id);
    const now = this.clock.now();
    const seen = user.props().ban?.at ?? null;
    user.unban(now);
    await this.accounts.saveBan(user, seen, [this.#audit(adminId, 'account.unbanned', id, {}, now)]);
    return this.get(id);
  }

  /**
   * Show one contact in full (SA-05): logged with the field and the reason, never the value. The
   * holder isn't told. The entry is written before the value is returned, so no reveal goes unlogged.
   */
  async reveal(adminId: string, id: string, { field, reason }: AdminRevealRequest): Promise<AdminRevealedContact> {
    const { phone, email, pendingEmail } = (await this.#account(id)).props();
    await this.auditLog.record(this.#audit(adminId, 'account.contact_revealed', id, { field, reason }, this.clock.now()));
    return field === 'phone' ? { field, value: phone, pendingEmail: null } : { field, value: email, pendingEmail };
  }

  /** An active customer or staff account; a Sernus admin is never helped here. */
  async #account(id: string): Promise<User> {
    const user = await this.accounts.findById(id);
    if (!user?.isActive || user.props().kind === 'admin') throw new NotFoundError('Account not found');
    return user;
  }

  async #assertCheck(user: User, check: SupportCheck, action: SupportAction): Promise<void> {
    const kind = user.props().kind as SupportKind;
    // The team role is read now, not from the screen, so a member removed or promoted meanwhile counts as they are.
    const teamRole = kind === 'staff' ? ((await this.memberships.findActive(user.id))?.role ?? null) : null;
    if (!supportCheckAllowed(check, { kind, teamRole }, action)) {
      throw new RuleViolationError('SUPPORT_CHECK_NOT_ENOUGH', 'This check is not enough for this account and action', { check });
    }
  }

  #audit(adminId: string, action: string, id: string, details: AdminAuditRecord['details'], at: Date): AdminAuditRecord {
    return { adminId, action, targetType: 'user', targetId: id, details, at };
  }

  async #view(user: User): Promise<AdminAccountView> {
    const { id, kind, emailConfirmedAt, pendingEmail, logInLockedUntil, ban } = user.props();
    const now = this.clock.now();
    const [team, deletionBlocker, warnings] = await Promise.all([
      kind === 'staff' ? this.memberships.findActive(id) : null,
      this.checks.blockerFor({ userId: id, kind }),
      kind === 'customer' ? this.accounts.warningsOf(id, ACCOUNT_WARNINGS) : [],
    ]);
    return {
      ...summaryOf(user),
      emailConfirmed: emailConfirmedAt !== null,
      pendingEmail: pendingEmail && maskEmail(pendingEmail),
      logInLockedUntil: logInLockedUntil && logInLockedUntil > now ? logInLockedUntil.toISOString() : null,
      team,
      deletionBlocker,
      ban: ban && { reason: ban.reason, note: ban.note, at: ban.at.toISOString() },
      warnings: warnings.map((w) => ({ id: w.id, reason: w.reason, note: w.note, at: w.at.toISOString() })),
    };
  }
}
