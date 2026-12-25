import { Inject, Injectable } from '@nestjs/common';
import { maskEmail, type AuthSession, type ResetLinkPreview, type ResetLinkPreviewRequest, type ResetPasswordRequest } from '@sernus/contracts';
import { ADMIN_AUDIT_LOG, type AdminAuditLog } from '../../../shared/application/admin-audit.port.js';
import { CLOCK, type Clock } from '../../../shared/application/clock.js';
import { UnauthorizedError } from '../../../shared/domain/index.js';
import type { EmailLink } from '../domain/email-link.js';
import type { User } from '../domain/user.js';
import { linkFor } from './email-link-token.js';
import { EMAIL_LINK_REPOSITORY, type EmailLinkRepository } from './ports/email-link.repository.js';
import { PASSWORD_HASHER, type PasswordHasher } from './ports/password-hasher.port.js';
import { SESSION_REPOSITORY, type SessionRepository } from './ports/session.repository.js';
import { SessionIssuer } from './session-issuer.js';
import { USER_ACCOUNT_REPOSITORY, type UserAccountRepository } from './ports/user-account.repository.js';

/**
 * Set a new password from a reset link (CA-11, CA-12): single use, 30 minutes, newest link only.
 * Every session of the account ends (whoever had the old password is logged out), any log-in
 * lockout ends, and the device that set the password is logged in (owner decided 2026-12-25:
 * "Save and log in"; holding the link already allows setting the password).
 */
@Injectable()
export class ResetPasswordUseCase {
  constructor(
    @Inject(USER_ACCOUNT_REPOSITORY) private readonly accounts: UserAccountRepository,
    @Inject(EMAIL_LINK_REPOSITORY) private readonly links: EmailLinkRepository,
    @Inject(SESSION_REPOSITORY) private readonly sessions: SessionRepository,
    private readonly issuer: SessionIssuer,
    @Inject(PASSWORD_HASHER) private readonly passwords: PasswordHasher,
    @Inject(ADMIN_AUDIT_LOG) private readonly audit: AdminAuditLog,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute({ token, password }: ResetPasswordRequest): Promise<AuthSession> {
    const { link, newestId, user } = await resetTarget(this.accounts, this.links, token);
    link.use(this.clock.now(), newestId);
    user.resetPassword(await this.passwords.hash(password));
    await this.links.useWith(user, link);
    const now = this.clock.now();
    await this.sessions.endAllForUser(user.id, 'password_reset', now);
    const { auth, sessionId } = await this.issuer.startSession(user);
    if (user.props().kind === 'admin') {
      await this.audit.record({ adminId: user.id, action: 'admin.password_reset', at: now });
      await this.audit.record({ adminId: user.id, action: 'admin.logged_in', targetType: 'session', targetId: sessionId, at: now });
    }
    return auth;
  }
}

/** The reset link a token opens and its account; EMAIL_LINK_EXPIRED unless the account is active and the link went to its confirmed email. */
const resetTarget = async (
  accounts: UserAccountRepository,
  links: EmailLinkRepository,
  token: string,
): Promise<{ link: EmailLink; newestId: string; user: User }> => {
  const { link, newestId } = await linkFor(links, token, 'reset_password');
  const user = await accounts.findById(link.props().userId);
  if (!user?.isActive) throw new UnauthorizedError('EMAIL_LINK_EXPIRED', 'Ask for a new link');
  // A link sent to an email the account has since replaced no longer works.
  const { email, emailConfirmedAt } = user.props();
  if (!emailConfirmedAt || link.props().email !== email) throw new UnauthorizedError('EMAIL_LINK_EXPIRED', 'Ask for a new link');
  return { link, newestId, user };
};

/**
 * Whose account a reset link is for, before a password is chosen (owner decided 2026-12-26): the
 * app shows the masked email and warns when another account is logged in, so a link someone sent
 * for their own account can't quietly log a victim into it. Leaves the link unused.
 */
@Injectable()
export class PreviewResetLinkUseCase {
  constructor(
    @Inject(USER_ACCOUNT_REPOSITORY) private readonly accounts: UserAccountRepository,
    @Inject(EMAIL_LINK_REPOSITORY) private readonly links: EmailLinkRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute({ token }: ResetLinkPreviewRequest): Promise<ResetLinkPreview> {
    const { link, newestId, user } = await resetTarget(this.accounts, this.links, token);
    link.checkUsable(this.clock.now(), newestId);
    return { userId: user.id, email: maskEmail(user.props().email) };
  }
}
